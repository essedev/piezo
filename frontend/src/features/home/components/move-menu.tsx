import type { Position } from "@engine/patch";
import type { Folder } from "../../documents/lib/api";
import { Menu, MenuItem } from "../../workspace/components/menu";

interface Props {
  at: Position;
  name: string;
  // The folder the patch is in now, null when in none.
  current: string | null;
  folders: Folder[];
  onMove: (folderId: string | null) => void;
  onNewFolder: () => void;
  onClose: () => void;
}

/** Where a patch can go: another folder, a new one, or out of every folder. */
export function MoveMenu({ at, name, current, folders, onMove, onNewFolder, onClose }: Props) {
  const choose = (action: () => void) => () => {
    action();
    onClose();
  };
  const others = folders.filter((f) => f.id !== current);
  return (
    <Menu
      at={at}
      width={240}
      title={`Sposta ${name}`}
      label="Sposta in una cartella"
      onClose={onClose}
    >
      {others.map((folder, i) => (
        <MenuItem key={folder.id} autoFocus={i === 0} onSelect={choose(() => onMove(folder.id))}>
          {folder.name}
        </MenuItem>
      ))}
      <MenuItem autoFocus={others.length === 0} hint="+" onSelect={choose(onNewFolder)}>
        Nuova cartella…
      </MenuItem>
      {current !== null && (
        <MenuItem onSelect={choose(() => onMove(null))}>Fuori dalle cartelle</MenuItem>
      )}
    </Menu>
  );
}
