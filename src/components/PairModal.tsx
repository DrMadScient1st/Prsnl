import React, { useState } from 'react';
import { AlertTriangle, Check, Copy, ExternalLink, X, UserX } from 'lucide-react';
import type { PlayerSlot } from '../types';
import { PLAYER_COLORS } from '../types';
import { QrCodeCanvas } from './QrCodeCanvas';

interface PairModalProps {
  open: boolean;
  onClose: () => void;
  roomCode: string;
  joinUrl: string;
  isPrivatePreview: boolean;
  transport: 'connecting' | 'ws' | 'p2p';
  connected: boolean;
  lanUrls: string[];
  players: (PlayerSlot | null)[];
  onKick: (slot: number) => void;
}

export function PairModal({
  open,
  onClose,
  roomCode,
  joinUrl,
  isPrivatePreview,
  transport,
  connected,
  lanUrls,
  players,
  onKick,
}: PairModalProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 bg-[#0B0F14]/82 flex items-center justify-center p-4 sm:p-6 z-50"
      onClick={onClose}
    >
      <div
        className="bg-[#131922] border border-white/10 rounded-2xl max-w-2xl w-full p-6 sm:p-8 animate-fade-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Pair phone controllers
            </h2>
            <p className="text-sm text-[#9AA5B4] mt-1">
              Scan with your phone camera to open the controller instantly. Max 4 players.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-lg bg-[#1A222D] flex items-center justify-center text-[#9AA5B4] hover:text-[#F4F1EA] transition-colors shrink-0"
            aria-label="Close pairing dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-6 grid sm:grid-cols-[auto_1fr] gap-6 items-start">
          {/* QR & Room Code */}
          <div className="flex flex-col items-center gap-3 bg-[#0B0F14] border border-white/[0.06] rounded-xl p-4">
            <QrCodeCanvas value={joinUrl} size={172} />
            <div className="text-center">
              <div className="text-[11px] text-[#9AA5B4]">Room code</div>
              <div className="font-mono-tabular text-2xl font-bold tracking-[0.22em] text-[#F4F1EA]">
                {roomCode || '····'}
              </div>
              <div className="text-[11px] text-[#9AA5B4] mt-1">
                {!connected
                  ? 'Opening room…'
                  : transport === 'p2p'
                  ? 'Direct P2P ready'
                  : 'WebSocket ready'}
              </div>
            </div>
          </div>

          {/* Actions & Connected Slots */}
          <div className="flex flex-col gap-5 min-w-0">
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={copyLink}
                className="px-4 py-2.5 rounded-lg bg-[#1A222D] border border-white/10 text-sm font-medium flex items-center gap-2 hover:bg-[#243040] transition-colors whitespace-nowrap"
              >
                {copied ? <Check className="w-4 h-4 text-[#1ED2C4]" /> : <Copy className="w-4 h-4" />}
                {copied ? 'Link copied' : 'Copy join link'}
              </button>
              <a
                href={joinUrl || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2.5 rounded-lg bg-[#FF5A4E] text-[#0B0F14] text-sm font-semibold flex items-center gap-2 hover:bg-[#ff6e63] transition-colors whitespace-nowrap"
              >
                <ExternalLink className="w-4 h-4" />
                Open phone view
              </a>
            </div>

            {joinUrl && (
              <div className="text-[11px] font-mono-tabular text-[#9AA5B4] bg-[#0B0F14] border border-white/[0.06] rounded-lg px-3 py-2 break-all select-all">
                {joinUrl}
              </div>
            )}

            {isPrivatePreview && (
              <div className="rounded-xl bg-[#F5B73B]/10 border border-[#F5B73B]/30 p-3.5 text-xs leading-relaxed text-[#F4F1EA]">
                <div className="font-semibold text-[#F5B73B] flex items-center gap-1.5 mb-1">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  Phones get a Google 403 on this private preview link
                </div>
                <p className="text-[#D4DBE5]">
                  This preview URL (<span className="font-mono-tabular">ais-dev-…</span>) requires
                  your AI Studio login. To pair real phones, open Couchbox from your{' '}
                  <strong className="text-[#F4F1EA]">Published / Shared URL</strong> on both your
                  TV/laptop and phone, or click <strong className="text-[#F4F1EA]">Open phone view</strong> above to test in another tab right here.
                </p>
              </div>
            )}

            {lanUrls.length > 0 && window.location.hostname === 'localhost' && (
              <p className="text-xs text-[#9AA5B4]">
                Same Wi-Fi TV tip: open <span className="font-mono-tabular text-[#F4F1EA]">{lanUrls[0]}</span> on your TV.
              </p>
            )}

            {/* 4 Player Slots */}
            <div className="flex flex-col gap-2">
              <div className="text-xs text-[#9AA5B4] font-medium">
                Controllers ({players.filter((p) => p?.connected).length} of 4 connected)
              </div>
              <div className="grid grid-cols-1 gap-2">
                {[0, 1, 2, 3].map((idx) => {
                  const p = players[idx];
                  const color = PLAYER_COLORS[idx];
                  return (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg bg-[#0B0F14] border border-white/[0.06]"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: p?.connected ? color : 'rgba(255,255,255,0.14)',
                          }}
                        />
                        <span
                          className="font-mono-tabular text-xs font-bold shrink-0"
                          style={{ color: p?.connected ? color : '#647082' }}
                        >
                          P{idx + 1}
                        </span>
                        <span className="text-sm truncate text-[#F4F1EA]">
                          {p?.connected ? p.name : 'Waiting for phone…'}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        {p?.connected && (
                          <>
                            <span className="font-mono-tabular text-xs text-[#9AA5B4]">
                              {p.rttMs > 0 ? `${p.rttMs} ms` : 'Live'}
                            </span>
                            <button
                              type="button"
                              onClick={() => onKick(idx)}
                              className="text-[#9AA5B4] hover:text-[#FF5A4E] transition-colors p-1"
                              aria-label={`Disconnect Player ${idx + 1}`}
                              title="Disconnect"
                            >
                              <UserX className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
