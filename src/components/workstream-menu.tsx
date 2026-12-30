"use client";

import Divider from "@mui/material/Divider";
import ListSubheader from "@mui/material/ListSubheader";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import { useState } from "react";

import { useBackClose } from "@/client/back";
import { useSharedState } from "@/client/shared-state";
import { createWorkstream } from "@/client/workstreams";
import { nextColor } from "@/lib/shared-state";

import { IconCheck, IconPin, IconPinOutlined, IconPlus } from "./icons";
import { WorkstreamDialog } from "./workstream-dialog";
import styles from "./workstream-menu.module.css";

export function WorkstreamMenu({
  anchor,
  current,
  newName = "",
  onClose,
  onCreate,
  onPick,
  session,
}: {
  anchor: HTMLElement | null;
  current: string | null;
  newName?: string;
  onClose: () => void;
  onCreate?: () => void;
  onPick: (workstreamId: string | null) => void;
  session?: {
    done: boolean;
    onDone: (done: boolean) => void;
    onPin: () => void;
    pinned: boolean;
  };
}) {
  const state = useSharedState();
  const [creating, setCreating] = useState(false);
  const open = anchor !== null;
  const workstreams = state.workstreams.filter(
    (workstream) => !workstream.archived || workstream.id === current,
  );

  useBackClose(open, onClose);

  return (
    <>
      <Menu
        anchorEl={anchor}
        className={styles.menu}
        onClose={onClose}
        open={open}
        slotProps={{ list: { dense: true } }}
      >
        <ListSubheader className={styles.head}>Workstream</ListSubheader>
        {workstreams.map((workstream) => (
          <MenuItem
            className={styles.item}
            key={workstream.id}
            onClick={() => {
              onClose();
              if (workstream.id !== current) onPick(workstream.id);
            }}
            selected={workstream.id === current}
          >
            <span aria-hidden className={styles.swatch} style={{ background: workstream.color }} />
            <span className={styles.label}>{workstream.name}</span>
            {workstream.id === current && <IconCheck className={styles.check} />}
          </MenuItem>
        ))}
        <MenuItem
          className={styles.item}
          onClick={() => {
            onClose();
            if (current !== null) onPick(null);
          }}
          selected={current === null}
        >
          <span aria-hidden className={`${styles.swatch} ${styles.loose}`} />
          <span className={styles.label}>General</span>
          {current === null && <IconCheck className={styles.check} />}
        </MenuItem>
        <MenuItem
          className={styles.item}
          onClick={() => {
            onClose();
            onCreate?.();
            setCreating(true);
          }}
        >
          <IconPlus className={styles.icon} />
          <span className={styles.label}>New workstream…</span>
        </MenuItem>
        {session && <Divider />}
        {session && (
          <MenuItem
            className={styles.item}
            onClick={() => {
              onClose();
              session.onPin();
            }}
          >
            {session.pinned ? (
              <IconPin className={styles.icon} />
            ) : (
              <IconPinOutlined className={styles.icon} />
            )}
            <span className={styles.label}>{session.pinned ? "Unpin" : "Pin"}</span>
          </MenuItem>
        )}
        {session && (
          <MenuItem
            className={styles.item}
            onClick={() => {
              onClose();
              session.onDone(!session.done);
            }}
          >
            <IconCheck className={styles.icon} />
            <span className={styles.label}>{session.done ? "Reopen" : "Mark done"}</span>
          </MenuItem>
        )}
      </Menu>
      {creating && (
        <WorkstreamDialog
          action="Create"
          initialColor={nextColor(state)}
          initialName={newName}
          onClose={() => setCreating(false)}
          onSubmit={(name, color) => {
            setCreating(false);
            onPick(createWorkstream(name, color));
          }}
          title="New workstream"
        />
      )}
    </>
  );
}
