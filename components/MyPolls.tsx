"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { browserStorage, forgetMyPoll, readMyPolls, type MyPoll } from "../lib/polls/my-polls.ts";
import { votesLabel } from "./ResultsBarChart.tsx";
import { Icon } from "./Icon.tsx";

type Status = { kind: "loading" } | { kind: "missing" } | { kind: "ok"; closed: boolean; votes: number };

// Kolik anket z přehledu se dotáže na aktuální stav (zbytek jen odkazem).
const MAX_STATUS_FETCHES = 20;

/**
 * Přehled anket vytvořených v tomhle prohlížeči (lib/polls/my-polls.ts).
 * Stav a počet hlasů bere ze stejného API jako stránka správy.
 */
export default function MyPolls() {
  const [polls, setPolls] = useState<MyPoll[] | null>(null);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});

  useEffect(() => {
    const list = readMyPolls(browserStorage());
    setPolls(list);
    for (const poll of list.slice(0, MAX_STATUS_FETCHES)) {
      setStatuses((current) => ({ ...current, [poll.moderatorToken]: { kind: "loading" } }));
      fetch(`/api/polls/moderator/${poll.moderatorToken}`, { cache: "no-store" })
        .then(async (response) => {
          if (response.status === 404) return { kind: "missing" } as const;
          if (!response.ok) throw new Error();
          const body = await response.json();
          return { kind: "ok", closed: body.pollStatus === "closed", votes: Number(body.totalVotes) || 0 } as const;
        })
        .then((status) => setStatuses((current) => ({ ...current, [poll.moderatorToken]: status })))
        .catch(() => setStatuses((current) => ({ ...current, [poll.moderatorToken]: { kind: "missing" } })));
    }
  }, []);

  if (!polls || polls.length === 0) return null;

  function forget(token: string) {
    forgetMyPoll(browserStorage(), token);
    setPolls(readMyPolls(browserStorage()));
  }

  return (
    <section className="mt-12 rounded-3xl border border-gray-200 bg-white p-5 shadow-soft sm:mt-16 sm:p-8" aria-labelledby="moje-ankety">
      <h2 id="moje-ankety" className="text-xl font-bold text-gray-900">
        Vaše ankety
      </h2>
      <p className="mt-1 text-sm text-gray-500">Ankety vytvořené nebo otevřené v tomto prohlížeči. Odkaz na správu máte také v e-mailu, pokud jste ho zadali.</p>
      <ul className="mt-4 divide-y divide-gray-100">
        {polls.map((poll) => {
          const status = statuses[poll.moderatorToken];
          return (
            <li key={poll.moderatorToken} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="truncate font-semibold text-gray-900">{poll.question}</p>
                <p className="text-xs text-gray-500">
                  Kód {poll.publicCode} · {new Date(poll.createdAt).toLocaleDateString("cs-CZ")}
                  {status?.kind === "ok" && ` · ${status.votes} ${votesLabel(status.votes)} · ${status.closed ? "ukončená" : "přijímá hlasy"}`}
                  {status?.kind === "missing" && " · vypršela nebo byla odstraněna"}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                {status?.kind !== "missing" && (
                  <Link
                    href={`/m/${poll.moderatorToken}`}
                    className="inline-flex min-h-[40px] items-center rounded-xl bg-brand px-4 text-sm font-semibold text-white hover:bg-brand-dark"
                  >
                    Výsledky a kód
                  </Link>
                )}
                <button
                  type="button"
                  onClick={() => forget(poll.moderatorToken)}
                  className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border-2 border-gray-200 text-gray-600 hover:border-red-200 hover:text-red-600"
                  aria-label={`Odebrat ze seznamu: ${poll.question}`}
                  title="Odebrat ze seznamu (hlasování se nesmaže)"
                >
                  <Icon name="trash" />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
