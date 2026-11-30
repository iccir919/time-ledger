"use client";

import { useEffect, useState } from "react";
import { signInWithGoogle } from "@/lib/google-sign-in";

type SignInButtonProps = {
  // Extra classes, e.g. for width; the look stays the same
  className?: string;
  // A small, quiet "Sign in" for headers, instead of the big green button
  compact?: boolean;
};

// The Google "G", in Google's colors, on a white circle so it reads on the accent button
function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 18 18" className="size-[18px] shrink-0">
      <circle cx="9" cy="9" r="8.5" fill="#fff" />
      <path d="M13.2 9.1c0-.3 0-.6-.1-.9H9v1.7h2.4c-.1.6-.4 1-.9 1.4v1.1H12c.8-.8 1.2-1.9 1.2-3.3Z" fill="#4285F4" />
      <path d="M9 13.5c1.2 0 2.2-.4 3-1.1l-1.5-1.1c-.4.3-.9.4-1.5.4-1.1 0-2.1-.8-2.4-1.8H5.1v1.1A4.5 4.5 0 0 0 9 13.5Z" fill="#34A853" />
      <path d="M6.6 9.9a2.7 2.7 0 0 1 0-1.8V7H5.1a4.5 4.5 0 0 0 0 4l1.5-1.1Z" fill="#FBBC05" />
      <path d="M9 6.3c.6 0 1.2.2 1.6.6l1.2-1.2A4.5 4.5 0 0 0 5.1 7l1.5 1.1C6.9 7.1 7.9 6.3 9 6.3Z" fill="#EA4335" />
    </svg>
  );
}

export default function SignInButton({ className = "", compact = false }: SignInButtonProps) {
  const [loading, setLoading] = useState(false);

  // Coming back from Google with the Back button restores this page as it was left,
  // stuck on "Redirecting...". Reset it so the button works again.
  useEffect(() => {
    const reset = (event: PageTransitionEvent) => {
      if (event.persisted) {
        setLoading(false);
      }
    };
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  async function signIn() {
    setLoading(true);
    const { error } = await signInWithGoogle();
    if (error) {
      setLoading(false);
    }
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={signIn}
        disabled={loading}
        className={`rounded-lg px-3 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100 hover:text-stone-900 disabled:opacity-60 ${className}`}
      >
        {loading ? "Redirecting..." : "Sign in"}
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={signIn}
      disabled={loading}
      className={`inline-flex h-12 items-center justify-center gap-2.5 rounded-lg bg-accent px-5 text-base font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-60 ${className}`}
    >
      <GoogleMark />
      {loading ? "Redirecting to Google..." : "Sign in with Google"}
    </button>
  );
}
