"use client";

import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import { useState } from "react";

import { renameSessionTitle } from "@/client/api";
import { useBackClose } from "@/client/back";

import styles from "./rename-session-dialog.module.css";

const MAX_TITLE = 200;

export function RenameSessionDialog({
  initialTitle,
  onClose,
  sessionId,
}: {
  initialTitle: string;
  onClose: () => void;
  sessionId: string;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const trimmed = title.trim();
  const unchanged = trimmed === initialTitle.trim();

  useBackClose(true, onClose);

  async function submit() {
    if (!trimmed || saving) return;
    if (unchanged) return onClose();
    setSaving(true);
    setError(null);
    try {
      await renameSessionTitle(sessionId, trimmed);
      onClose();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not rename the session");
      setSaving(false);
    }
  }

  return (
    <Dialog fullWidth maxWidth="xs" onClose={onClose} open>
      <DialogTitle className={styles.title}>Rename session</DialogTitle>
      <DialogContent className={styles.content}>
        <TextField
          autoFocus
          error={error !== null}
          fullWidth
          helperText={error ?? "Also shows in claude --resume"}
          id="session-title"
          label="Title"
          margin="dense"
          name="session-title"
          onChange={(event) => setTitle(event.target.value)}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void submit();
            }
          }}
          slotProps={{ htmlInput: { maxLength: MAX_TITLE } }}
          value={title}
        />
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!trimmed || saving} onClick={() => void submit()} variant="contained">
          {saving ? "Saving…" : "Save"}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
