"""Sub-patches through MCP on real Postgres: an agent defines a sub-patch, places an instance
and plugs it in, works inside the definition, reads it, renders the live patch and undoes."""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture

VOICE: dict[str, Any] = {
    "name": "Voce",
    "patch": {
        "modules": [
            {"id": "altezza", "type": "inlet", "params": {}, "label": "Altezza"},
            {"id": "porta", "type": "inlet", "params": {}, "label": "Porta"},
            {
                "id": "cristallo-1",
                "type": "osc",
                "params": {"drift": 0, "level": 0.8, "shape": 0, "tune": 0},
            },
            {
                "id": "respiro-1",
                "type": "env",
                "params": {"attack": 0.005, "decay": 0.2, "sustain": 0.6, "release": 0.3},
            },
            {"id": "valvola-1", "type": "vca", "params": {"gain": 1}},
            {"id": "uscita", "type": "outlet", "params": {}},
        ],
        "cables": [
            {
                "from": {"module": "altezza", "port": "out"},
                "to": {"module": "cristallo-1", "port": "pitch"},
            },
            {
                "from": {"module": "porta", "port": "out"},
                "to": {"module": "respiro-1", "port": "gate"},
            },
            {
                "from": {"module": "cristallo-1", "port": "out"},
                "to": {"module": "valvola-1", "port": "in"},
            },
            {
                "from": {"module": "respiro-1", "port": "out"},
                "to": {"module": "valvola-1", "port": "cv"},
            },
            {
                "from": {"module": "valvola-1", "port": "out"},
                "to": {"module": "uscita", "port": "in"},
            },
        ],
        "layout": {
            "modules": {
                "altezza": {"x": 0, "y": 0},
                "porta": {"x": 0, "y": 120},
                "cristallo-1": {"x": 260, "y": 0},
                "respiro-1": {"x": 260, "y": 200},
                "valvola-1": {"x": 520, "y": 0},
                "uscita": {"x": 780, "y": 0},
            }
        },
    },
}


async def test_an_agent_builds_and_uses_a_sub_patch(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:write"])

        async def tool(name: str, args: dict[str, Any]) -> Any:
            failed, data = await call_tool(client, token, name, args)
            assert not failed, data
            return data

        await tool("add_module", {"module_type": "keyboard"})
        await tool("add_module", {"module_type": "output"})
        await tool(
            "apply_operations",
            {"operations": [{"op": "set_definition", "id": "voce", "definition": VOICE}]},
        )
        added = await tool("add_module", {"module_type": "sub:voce", "near": "tastiera-1"})
        assert added["module_id"] == "voce-1" and added["label"] == "Voce"
        await tool(
            "apply_operations",
            {
                "operations": [
                    {
                        "op": "connect",
                        "from": {"module": "tastiera-1", "port": "pitch"},
                        "to": {"module": "voce-1", "port": "altezza"},
                    },
                    {
                        "op": "connect",
                        "from": {"module": "tastiera-1", "port": "gate"},
                        "to": {"module": "voce-1", "port": "porta"},
                    },
                    {
                        "op": "connect",
                        "from": {"module": "voce-1", "port": "uscita"},
                        "to": {"module": "altoparlante-1", "port": "left"},
                    },
                ]
            },
        )
        heard = await tool("render_patch", {})
        assert heard["features"]["register"]["pitch_name"] == "C4"

        inner = await tool(
            "add_module", {"module_type": "ladder", "definition": "voce", "near": "cristallo-1"}
        )
        assert inner["module_id"] == "prisma-1"
        failed, error = await call_tool(
            client, token, "add_module", {"module_type": "sub:voce", "definition": "voce"}
        )
        assert failed and "Unknown module type" in error
        seen = await tool("get_patch", {"definition": "voce"})
        assert [p["id"] for p in seen["inputs"]] == ["altezza", "porta"]
        assert [p["label"] for p in seen["inputs"]] == ["Altezza", "Porta"]
        assert seen["inputs"][1]["signal"] == "gate" and seen["outputs"][0]["signal"] == "audio"
        assert seen["instances"] == ["voce-1"]
        assert "prisma-1" in seen["boxes"]
        whole = await tool("get_patch", {})
        assert any("sub-patch definition voce" in line for line in whole["summary"])
        assert not any("No output module" in line for line in whole["summary"])

        # Taking the gate's inlet out unplugs the instance's gate cable; undo puts both back.
        await tool(
            "apply_operations",
            {"operations": [{"op": "remove_module", "id": "porta", "definition": "voce"}]},
        )
        whole = await tool("get_patch", {})
        assert not any(c["to"]["port"] == "porta" for c in whole["patch"]["cables"])
        await tool("undo", {})
        whole = await tool("get_patch", {})
        assert any(c["to"]["port"] == "porta" for c in whole["patch"]["cables"])
        history = await tool("get_history", {})
        assert any(
            "inside definition voce" in o for c in history["changes"] for o in c["operations"]
        )
