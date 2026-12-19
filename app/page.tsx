"use client";

import Link from "next/link";
import { SignInButton, SignedIn, SignedOut } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { categoryLabel } from "@/components/labels";

export default function PublicPage() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <main className="container">
      <header className="hero">
        <h1>LendLoop</h1>
        <p className="tagline">Borrow what you need. Lend what you don&apos;t.</p>
        <SignedOut>
          <SignInButton mode="modal" forceRedirectUrl="/app">
            <button className="primary">Sign in to lend or borrow</button>
          </SignInButton>
        </SignedOut>
        <SignedIn>
          <Link href="/app" className="button primary">
            Go to your board
          </Link>
        </SignedIn>
      </header>

      <section>
        <h2>Tools in the neighborhood</h2>
        {tools === undefined ? (
          <p className="muted">Loading…</p>
        ) : tools.length === 0 ? (
          <p className="muted">No tools listed yet. Be the first!</p>
        ) : (
          <ul className="grid">
            {tools.map((t) => (
              <li key={t._id} className="card">
                <strong>{t.name}</strong>
                <span className="pill">{categoryLabel(t.category)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
