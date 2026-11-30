"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { deleteAccount } from "./actions";

// The delete button, disabled until the form is valid and while it runs
function DeleteButton({ ready }: { ready: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={!ready || pending}
      className="h-10 rounded-lg bg-red-700 px-4 text-sm font-semibold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-40"
    >
      {pending ? "Deleting..." : "Delete my account"}
    </button>
  );
}

// Delete account: a button that opens a short form, where the user types "delete" to confirm
export default function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const ready = typed.trim().toLowerCase() === "delete";

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="h-10 rounded-lg border border-red-300 px-4 text-sm font-medium text-red-700 transition-colors hover:bg-red-50"
      >
        Delete account
      </button>
    );
  }

  return (
    <form action={deleteAccount} className="rounded-lg border border-red-200 bg-red-50 p-4">
      <p className="text-sm leading-relaxed text-stone-800">
        This deletes your categories, goals, plans, tracked calendars and every copied event, and removes
        Time Register&apos;s access to your Google account. It can&apos;t be undone. Your Google calendars,
        including Plan and Log, stay as they are.
      </p>
      <label htmlFor="confirm-delete" className="mt-4 block text-sm font-medium text-stone-800">
        Type <span className="font-semibold">delete</span> to confirm
      </label>
      <input
        id="confirm-delete"
        name="confirm"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        autoComplete="off"
        className="mt-1.5 block h-10 w-full max-w-xs rounded-lg border border-stone-300 bg-white px-3 text-sm"
      />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <DeleteButton ready={ready} />
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setTyped("");
          }}
          className="h-10 rounded-lg px-3 text-sm text-stone-600 hover:bg-white hover:text-stone-900"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
