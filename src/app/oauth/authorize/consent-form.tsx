"use client";

import { useState } from "react";

interface Props {
  clientId: string;
  redirectUri: string;
  state?: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
}

export function ConsentForm(props: Props) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const approve = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client_id: props.clientId,
          redirect_uri: props.redirectUri,
          state: props.state,
          code_challenge: props.codeChallenge,
          code_challenge_method: props.codeChallengeMethod,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error_description || data.error || "Gagal memberi izin");
        setLoading(false);
        return;
      }
      window.location.href = data.redirect_url;
    } catch {
      setError("Terjadi kesalahan jaringan");
      setLoading(false);
    }
  };

  const deny = () => {
    const url = new URL(props.redirectUri);
    url.searchParams.set("error", "access_denied");
    if (props.state) url.searchParams.set("state", props.state);
    window.location.href = url.toString();
  };

  return (
    <div className="space-y-3">
      {error && <p id="authorize-error" className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-3">
        <button
          id="authorize-deny"
          type="button"
          onClick={deny}
          disabled={loading}
          className="flex-1 py-2.5 rounded-xl text-sm font-semibold border border-outline-variant text-on-surface hover:bg-surface transition-all disabled:opacity-60"
        >
          Tolak
        </button>
        <button
          id="authorize-approve"
          type="button"
          onClick={approve}
          disabled={loading}
          className="flex-1 bg-primary text-on-primary py-2.5 rounded-xl text-sm font-bold hover:bg-primary-container transition-all active:scale-[0.98] disabled:opacity-60"
        >
          {loading ? "Memproses..." : "Izinkan"}
        </button>
      </div>
    </div>
  );
}
