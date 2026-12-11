"use client";

import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import { useState } from "react";

import { useBackClose } from "@/client/back";
import { WORKSTREAM_COLORS } from "@/lib/shared-state";

import styles from "./workstream-dialog.module.css";

export function WorkstreamDialog({
  action,
  initialColor,
  initialName = "",
  onClose,
  onSubmit,
  title,
}: {
  action: string;
  initialColor: string;
  initialName?: string;
  onClose: () => void;
  onSubmit: (name: string, color: string) => void;
  title: string;
}) {
  const [name, setName] = useState(initialName);
  const [color, setColor] = useState(initialColor);
  const trimmed = name.trim();

  useBackClose(true, onClose);

  function submit() {
    if (!trimmed) return;
    onSubmit(trimmed.slice(0, 120), color);
  }

  return (
    <Dialog fullWidth maxWidth="xs" onClose={onClose} open>
      <DialogTitle className={styles.title}>{title}</DialogTitle>
      <DialogContent className={styles.content}>
        <label className={styles.label} htmlFor="workstream-name">
          Name
        </label>
        <TextField
          autoFocus
          fullWidth
          id="workstream-name"
          name="workstream-name"
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              submit();
            }
          }}
          placeholder="CMP-1234 billing export"
          slotProps={{ htmlInput: { maxLength: 120 } }}
          value={name}
        />
        <div aria-label="Colour" className={styles.colors} role="radiogroup">
          {WORKSTREAM_COLORS.map((value) => (
            <button
              aria-checked={value === color}
              aria-label={`Colour ${value}`}
              className={`${styles.swatch} ${value === color ? styles.on : ""}`}
              key={value}
              onClick={() => setColor(value)}
              role="radio"
              style={{ background: value }}
              type="button"
            />
          ))}
        </div>
      </DialogContent>
      <DialogActions>
        <Button color="inherit" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!trimmed} onClick={submit} variant="contained">
          {action}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
