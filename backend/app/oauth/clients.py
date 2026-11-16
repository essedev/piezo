"""OAuth clients in Postgres: metadata documents fetched and cached, dynamic registrations.

A metadata document client is created or refreshed when /authorize meets its URL; the token
endpoint only reads what is stored. Dynamic registrations that never got a grant are retired
after a day, so the public /register cannot fill the table. Every function runs in the
caller's transaction.
"""

import secrets
from datetime import datetime, timedelta

from sqlalchemy import exists, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.oauth import cimd
from app.oauth.client_metadata import ClientMetadata
from app.oauth.models import OAuthClient, OAuthGrant
from app.oauth.urls import is_metadata_document_id, valid_metadata_document_url

METADATA_DOCUMENT = "metadata_document"
DYNAMIC = "dynamic"
UNUSED_DYNAMIC_CLIENT_LIFETIME = timedelta(days=1)


class UnknownClient(Exception):
    """The client_id is not a usable client; the message says why, for the client's developer."""


def metadata_of(client: OAuthClient) -> ClientMetadata:
    """The stored metadata of a client, typed."""
    data = client.metadata_
    return ClientMetadata(
        client_name=data.get("client_name"),
        redirect_uris=list(data.get("redirect_uris", [])),
        logo_uri=data.get("logo_uri"),
        scope=data.get("scope"),
    )


async def active_client(session: AsyncSession, client_id: str) -> OAuthClient | None:
    """The stored, non-retired client with this client_id; never fetches."""
    return await session.scalar(
        select(OAuthClient).where(
            OAuthClient.client_id == client_id, OAuthClient.deleted_at.is_(None)
        )
    )


async def resolve_client(session: AsyncSession, client_id: str, now: datetime) -> OAuthClient:
    """The client of an authorization request, fetching its metadata document when stale."""
    stored = await active_client(session, client_id)
    if not is_metadata_document_id(client_id):
        if stored is None or stored.registration != DYNAMIC:
            raise UnknownClient("unknown client_id")
        return stored
    if not valid_metadata_document_url(client_id):
        raise UnknownClient("a client_id URL needs https, a path, and no fragment or user")
    expires = stored.metadata_expires_at if stored else None
    if stored is not None and expires is not None and expires > now:
        return stored
    try:
        fetched = await cimd.fetch_metadata_document(client_id)
    except cimd.MetadataDocumentError as error:
        raise UnknownClient(str(error)) from None
    values = {
        "metadata": dict(fetched.metadata),
        "metadata_expires_at": now + fetched.cache_for,
    }
    # Two requests may fetch the same new document at once: the second updates the first's row.
    statement = (
        insert(OAuthClient)
        .values(client_id=client_id, registration=METADATA_DOCUMENT, **values)
        .on_conflict_do_update(
            index_elements=["client_id"],
            index_where=OAuthClient.deleted_at.is_(None),
            set_={**values, "updated_at": now},
        )
        .returning(OAuthClient)
    )
    client = await session.scalar(statement, execution_options={"populate_existing": True})
    assert client is not None
    return client


async def register_client(
    session: AsyncSession, metadata: ClientMetadata, now: datetime
) -> OAuthClient:
    """A new dynamic registration (RFC 7591), after retiring the unused old ones."""
    await retire_unused_dynamic_clients(session, now)
    client = OAuthClient(
        client_id=f"piezo-{secrets.token_urlsafe(24)}",
        registration=DYNAMIC,
        metadata_=dict(metadata),
    )
    session.add(client)
    await session.flush()
    return client


async def retire_unused_dynamic_clients(session: AsyncSession, now: datetime) -> None:
    """Soft-deletes the dynamic registrations older than a day that never got a grant."""
    has_grant = exists().where(OAuthGrant.oauth_client_id == OAuthClient.id)
    await session.execute(
        update(OAuthClient)
        .where(
            OAuthClient.registration == DYNAMIC,
            OAuthClient.deleted_at.is_(None),
            OAuthClient.created_at < now - UNUSED_DYNAMIC_CLIENT_LIFETIME,
            ~has_grant,
        )
        .values(deleted_at=now)
    )
