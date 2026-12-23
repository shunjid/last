"use client";

import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import TextField from "@mui/material/TextField";
import { useMemo, useState } from "react";

import { useBackClose } from "@/client/back";
import { useSharedState } from "@/client/shared-state";
import { createWorkstream, realWorkstreamId } from "@/client/workstreams";
import { useKeyboardInset } from "@/client/use-keyboard-inset";
import { COARSE_QUERY, SHEET_QUERY, useMediaQuery } from "@/client/use-media-query";
import { basename, homeRelative, relativeStamp } from "@/lib/format";
import { nextColor } from "@/lib/shared-state";
import type { FolderChoice } from "@/lib/types";

import styles from "./folder-picker.module.css";
import { IconFolder, IconPlus, IconSearch, IconXmark } from "./icons";
import { WorkstreamDialog } from "./workstream-dialog";

function under(path: string, root: string): boolean {
  return path === root || path.startsWith(root.endsWith("/") ? root : `${root}/`);
}

function typedPath(query: string, home: string, folders: FolderChoice[]): string | null {
  let raw = query.trim();
  if (raw.startsWith("~")) raw = `${home}${raw.slice(1)}`;
  if (!raw.startsWith("/")) return null;
  while (raw.length > 1 && raw.endsWith("/")) raw = raw.slice(0, -1);
  if (folders.some((folder) => folder.cwd === raw)) return null;
  return folders.some((folder) => under(raw, folder.cwd)) ? raw : null;
}

export function FolderPicker({
  folders,
  home,
  onClose,
  onPick,
  open,
  workstreamCwds,
  workstreamId,
}: {
  folders: FolderChoice[];
  home: string;
  onClose: () => void;
  onPick: (cwd: string, workstreamId: string | null) => void;
  open: boolean;
  workstreamCwds: Record<string, string[]>;
  workstreamId: string | null;
}) {
  const [query, setQuery] = useState("");
  const shared = useSharedState();
  const [chosen, setChosen] = useState<string | null>(realWorkstreamId(workstreamId));
  const [openedFor, setOpenedFor] = useState<string | null | undefined>(undefined);
  const [creating, setCreating] = useState(false);
  const marker = open ? (workstreamId ?? "") : undefined;
  if (marker !== openedFor) {
    setOpenedFor(marker);
    if (open) setChosen(realWorkstreamId(workstreamId));
  }
  const workstreams = shared.workstreams.filter(
    (workstream) => !workstream.archived || workstream.id === chosen,
  );
  const chosenWorkstream = shared.workstreams.find((workstream) => workstream.id === chosen);
  const sheet = useMediaQuery(SHEET_QUERY);
  const coarse = useMediaQuery(COARSE_QUERY);
  const keyboardInset = useKeyboardInset();
  const keyboard = keyboardInset > 0 ? { paddingBottom: keyboardInset } : undefined;

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const found = needle
      ? folders.filter(
          (folder) =>
            folder.label.toLowerCase().includes(needle) ||
            folder.cwd.toLowerCase().includes(needle),
        )
      : folders;
    const used = chosen ? (workstreamCwds[chosen] ?? []) : [];
    if (used.length === 0) return found;
    return [
      ...found.filter((folder) => used.includes(folder.cwd)),
      ...found.filter((folder) => !used.includes(folder.cwd)),
    ];
  }, [chosen, folders, query, workstreamCwds]);

  const usedHere = chosen ? (workstreamCwds[chosen] ?? []) : [];

  const typed = useMemo(() => typedPath(query, home, folders), [folders, home, query]);

  function pick(cwd: string) {
    setQuery("");
    onPick(cwd, chosen);
  }

  function close() {
    setQuery("");
    onClose();
  }

  useBackClose(open, close);

  return (
    <Dialog
      fullScreen={sheet}
      fullWidth
      maxWidth="sm"
      onClose={close}
      open={open}
      slotProps={{
        container: { style: sheet ? undefined : keyboard },
        paper: { className: styles.paper, style: sheet ? keyboard : undefined },
      }}
    >
      <DialogTitle className={styles.title}>
        Where should this chat run?
        <span className={styles.subtitle}>
          Claude Code works inside one folder. Pick the folder you want it to read and change.
        </span>
        {sheet && (
          <IconButton aria-label="Close" className={styles.close} onClick={close}>
            <IconXmark />
          </IconButton>
        )}
      </DialogTitle>

      <DialogContent className={styles.content} dividers>
        <div className={styles.workstreams}>
          <span className={styles.workstreamsLabel}>Workstream</span>
          <div aria-label="Workstream" className={styles.chips} role="radiogroup">
            <button
              aria-checked={chosen === null}
              className={`${styles.wsChip} ${chosen === null ? styles.wsChipOn : ""}`}
              onClick={() => setChosen(null)}
              role="radio"
              type="button"
            >
              General
            </button>
            {workstreams.map((workstream) => (
              <button
                aria-checked={chosen === workstream.id}
                className={`${styles.wsChip} ${chosen === workstream.id ? styles.wsChipOn : ""}`}
                key={workstream.id}
                onClick={() => setChosen(workstream.id)}
                role="radio"
                type="button"
              >
                <span
                  aria-hidden
                  className={styles.wsSwatch}
                  style={{ background: workstream.color }}
                />
                {workstream.name}
              </button>
            ))}
            <button className={styles.wsChip} onClick={() => setCreating(true)} type="button">
              <IconPlus />
              New workstream
            </button>
          </div>
          <span className={styles.workstreamsHint}>
            {chosenWorkstream
              ? `The chat joins ${chosenWorkstream.name} and gets its shared notes.`
              : "Chats without a workstream can be filed later from their ⋯ menu or the header chip."}
          </span>
        </div>
        <TextField
          autoFocus={!coarse}
          className={styles.search}
          fullWidth
          id="folder-search"
          name="folder-search"
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search folders"
          size="small"
          slotProps={{
            htmlInput: { "aria-label": "Search folders" },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <IconSearch />
                </InputAdornment>
              ),
              endAdornment: query ? (
                <InputAdornment position="end">
                  <IconButton
                    aria-label="Clear search"
                    className={styles.clear}
                    onClick={() => setQuery("")}
                  >
                    <IconXmark />
                  </IconButton>
                </InputAdornment>
              ) : null,
            },
          }}
          value={query}
        />

        <div className={styles.list}>
          {typed && (
            <div className={styles.group}>
              <p className={styles.groupHead}>
                <span className={styles.groupName}>Use this path</span>
                <span className={styles.groupNote}>It sits inside a folder you trust</span>
              </p>

              <button className={styles.item} onClick={() => pick(typed)} type="button">
                <span className={styles.glyph}>
                  <IconFolder />
                </span>
                <span className={styles.text}>
                  <span className={styles.name}>{basename(typed)}</span>
                  <span className={styles.path}>{homeRelative(typed, home)}</span>
                </span>
                <span className={styles.meta}>open here</span>
              </button>
            </div>
          )}

          {matches.length === 0 ? (
            typed ? null : (
              <p className={styles.empty}>
                {folders.length === 0
                  ? "No folders yet. Run claude in a folder once and say yes to the trust prompt, then reload this page."
                  : "Nothing matches that search."}
              </p>
            )
          ) : (
            <div className={styles.group}>
              {matches.map((folder) => (
                <button
                  className={styles.item}
                  key={folder.cwd}
                  onClick={() => pick(folder.cwd)}
                  type="button"
                >
                  <span className={styles.glyph}>
                    <IconFolder />
                  </span>
                  <span className={styles.text}>
                    <span className={styles.name}>
                      {folder.label}
                      {usedHere.includes(folder.cwd) && (
                        <span className={styles.usedHere}> · used in this workstream</span>
                      )}
                    </span>
                    <span className={styles.path}>{homeRelative(folder.cwd, home)}</span>
                  </span>
                  <span className={styles.meta}>
                    {folder.sessionCount > 0
                      ? `${folder.sessionCount} chat${folder.sessionCount > 1 ? "s" : ""}`
                      : "no chats yet"}
                    {folder.lastModified !== null && ` · ${relativeStamp(folder.lastModified)}`}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </DialogContent>

      {creating && (
        <WorkstreamDialog
          action="Create"
          initialColor={nextColor(shared)}
          onClose={() => setCreating(false)}
          onSubmit={(name, color) => {
            setCreating(false);
            setChosen(createWorkstream(name, color));
          }}
          title="New workstream"
        />
      )}

      {!sheet && (
        <DialogActions className={styles.actions}>
          <Button className={styles.cancel} color="inherit" onClick={close} variant="text">
            Cancel
          </Button>
        </DialogActions>
      )}
    </Dialog>
  );
}
