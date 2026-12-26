import { NodeResizer, type Node, type NodeProps } from "@xyflow/react";
import { useState } from "react";
import { say } from "@engine/locale";
import { FRAME_MIN, FRAME_TITLE_MAX, type Frame } from "@engine/patch";
import { useLocale } from "../../../lib/locale";

export interface FrameNodeData extends Record<string, unknown> {
  frameId: string;
  frame: Frame;
  // The whole frame after a rename or a resize, as one operation.
  onChange: (frameId: string, frame: Frame) => void;
}

export type FrameNodeType = Node<FrameNodeData, "frame">;

// A named area behind the modules: drag it by its title bar to carry what is inside, resize it
// from its edges when selected, double click the title to rename it.
export function FrameNode({ data, selected }: NodeProps<FrameNodeType>) {
  // React Flow renders a node again only when its data changes, not with the page.
  useLocale();
  const { frameId, frame, onChange } = data;
  const [editing, setEditing] = useState(false);
  const commit = (title: string) => {
    setEditing(false);
    const trimmed = title.trim().slice(0, FRAME_TITLE_MAX);
    if (trimmed && trimmed !== frame.title) onChange(frameId, { ...frame, title: trimmed });
  };
  return (
    <div className={`frame-node h-full w-full rounded-device ${selected ? "frame-selected" : ""}`}>
      <NodeResizer
        isVisible={selected}
        minWidth={FRAME_MIN}
        minHeight={FRAME_MIN}
        lineClassName="frame-resize-line"
        handleClassName="frame-resize-handle"
        onResizeEnd={(_event, box) =>
          onChange(frameId, {
            ...frame,
            x: Math.round(box.x),
            y: Math.round(box.y),
            width: Math.round(box.width),
            height: Math.round(box.height),
          })
        }
      />
      <div className="frame-title flex h-8 items-center px-3">
        {editing ? (
          <input
            autoFocus
            defaultValue={frame.title}
            maxLength={FRAME_TITLE_MAX}
            aria-label={say("Frame name", "Nome della cornice")}
            className="nodrag w-full bg-transparent font-mono text-[11px] tracking-[0.14em] text-ink uppercase outline-none"
            onBlur={(event) => commit(event.currentTarget.value)}
            onKeyDown={(event) => {
              event.stopPropagation(); // typing must not play notes or delete the frame
              if (event.key === "Enter") commit(event.currentTarget.value);
              if (event.key === "Escape") setEditing(false);
            }}
          />
        ) : (
          <h2
            className="frame-name cursor-text truncate font-mono text-[11px] tracking-[0.14em] uppercase"
            onDoubleClick={() => setEditing(true)}
            title={say("Double-click to rename", "Doppio clic per rinominare")}
          >
            {frame.title}
          </h2>
        )}
      </div>
    </div>
  );
}
