"use client";

import { useEffect, useState } from "react";
import { UserButton } from "@clerk/nextjs";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import Browse from "@/components/Browse";
import MyListings from "@/components/MyListings";
import MyRequests from "@/components/MyRequests";
import IncomingRequests from "@/components/IncomingRequests";
import AdminPanel from "@/components/AdminPanel";

type Tab = "browse" | "listings" | "requests" | "incoming" | "admin";

export default function Board() {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const storeUser = useMutation(api.users.store);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState<Tab>("browse");
  const me = useQuery(api.users.me, ready ? {} : "skip");

  useEffect(() => {
    if (!isAuthenticated) return;
    storeUser().then(() => setReady(true));
  }, [isAuthenticated, storeUser]);

  if (isLoading || !ready || !me) return <main className="container muted">Loading…</main>;

  const tabs: [Tab, string][] = [
    ["browse", "All tools"],
    ["listings", "My listings"],
    ["requests", "My requests"],
    ["incoming", "Incoming requests"],
  ];
  if (me.role === "admin") tabs.push(["admin", "Admin"]);

  return (
    <main className="container">
      <header className="topbar">
        <h1>LendLoop</h1>
        <div className="row">
          {me.role === "admin" && <span className="pill">admin</span>}
          <UserButton />
        </div>
      </header>
      <nav className="tabs">
        {tabs.map(([key, label]) => (
          <button key={key} className={tab === key ? "tab active" : "tab"} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </nav>
      {tab === "browse" && <Browse />}
      {tab === "listings" && <MyListings />}
      {tab === "requests" && <MyRequests />}
      {tab === "incoming" && <IncomingRequests />}
      {tab === "admin" && me.role === "admin" && <AdminPanel />}
    </main>
  );
}
