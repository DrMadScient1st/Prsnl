import React, { useState } from 'react';
import { Gamepad2, Play, Smartphone, Volume2, VolumeX } from 'lucide-react';
import { GAME_CATALOG, HERO_ART, SECTIONS } from '../lib/catalog';
import type { GameId, PlayerSection, PlayerSlot } from '../types';
import { PLAYER_COLORS } from '../types';
import { QrCodeCanvas } from './QrCodeCanvas';

interface ConsoleHubProps {
  roomCode: string;
  joinUrl: string;
  isPrivatePreview: boolean;
  players: (PlayerSlot | null)[];
  connectedCount: number;
  muted: boolean;
  onToggleMute: () => void;
  onOpenPair: () => void;
  onLaunchGame: (id: GameId) => void;
}

export function ConsoleHub({
  roomCode,
  joinUrl,
  isPrivatePreview,
  players,
  connectedCount,
  muted,
  onToggleMute,
  onOpenPair,
  onLaunchGame,
}: ConsoleHubProps) {
  const [activeFilter, setActiveFilter] = useState<'all' | PlayerSection>('all');

  const visibleSections =
    activeFilter === 'all' ? SECTIONS : SECTIONS.filter((s) => s.id === activeFilter);

  return (
    <div className="min-h-dvh bg-[#0B0F14] text-[#F4F1EA] flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="w-full max-w-[1440px] mx-auto px-6 sm:px-10 h-18 flex items-center justify-between gap-8 border-b border-white/[0.06] shrink-0">
        <span className="font-display font-bold text-xl tracking-tight whitespace-nowrap shrink-0">
          Couchbox
        </span>

        <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#9AA5B4]">
          <button
            type="button"
            onClick={() => setActiveFilter('all')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeFilter === 'all'
                ? 'text-[#F4F1EA] underline underline-offset-8 decoration-[#FF5A4E] decoration-2'
                : 'hover:text-[#F4F1EA]'
            }`}
          >
            All Games
          </button>
          <button
            type="button"
            onClick={() => setActiveFilter('solo')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeFilter === 'solo'
                ? 'text-[#F4F1EA] underline underline-offset-8 decoration-[#FF5A4E] decoration-2'
                : 'hover:text-[#F4F1EA]'
            }`}
          >
            Solo
          </button>
          <button
            type="button"
            onClick={() => setActiveFilter('duo')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeFilter === 'duo'
                ? 'text-[#F4F1EA] underline underline-offset-8 decoration-[#1ED2C4] decoration-2'
                : 'hover:text-[#F4F1EA]'
            }`}
          >
            Duo
          </button>
          <button
            type="button"
            onClick={() => setActiveFilter('squad')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              activeFilter === 'squad'
                ? 'text-[#F4F1EA] underline underline-offset-8 decoration-[#F5B73B] decoration-2'
                : 'hover:text-[#F4F1EA]'
            }`}
          >
            Squad
          </button>
        </nav>

        <button
          type="button"
          onClick={onOpenPair}
          className="px-4 py-2.5 rounded-lg bg-[#F4F1EA] text-[#0B0F14] text-sm font-semibold flex items-center gap-2 hover:bg-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="w-4 h-4" />
          Pair Phones ({connectedCount}/4)
        </button>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-6 sm:px-10 py-8 sm:py-10 flex flex-col gap-12">
        {/* Hero Stage: Widescreen Key Art + Instant QR Scan Card */}
        <section className="relative rounded-2xl overflow-hidden bg-[#131922] border border-white/[0.08] min-h-[340px] lg:min-h-[380px] grid lg:grid-cols-[1.35fr_auto] items-stretch">
          {/* Background Key Art with measured left-side contrast scrim */}
          <img
            src={HERO_ART}
            alt="Couchbox orbital arcade lounge arena"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover object-center opacity-85"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#0B0F14] via-[#0B0F14]/88 to-[#0B0F14]/45" />

          {/* Left: Primary Headline & Actions */}
          <div className="relative z-10 p-8 sm:p-12 flex flex-col justify-center gap-5 max-w-2xl">
            <div className="text-xs font-medium text-[#9AA5B4] flex items-center gap-2">
              <span>Smart TV & Laptop</span>
              <span aria-hidden="true">·</span>
              <span>Shared Screen Co-op</span>
              <span aria-hidden="true">·</span>
              <span>Up to 4 Phones</span>
            </div>

            <h1 className="font-display text-4xl sm:text-5xl lg:text-[54px] font-extrabold tracking-tight leading-[1.06] text-balance text-[#F4F1EA]">
              One screen for everyone. Phones in hand.
            </h1>

            <p className="text-base text-[#C4CCD7] max-w-lg leading-relaxed">
              Scan the code once to turn up to four phones into instant low-latency game
              controllers—zero downloads, zero split screen.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-2">
              <button
                type="button"
                onClick={() => onLaunchGame('solar-drift')}
                className="px-6 py-3.5 rounded-xl bg-[#FF5A4E] text-[#0B0F14] font-display font-bold text-base flex items-center gap-2 hover:bg-[#ff6e63] transition-colors whitespace-nowrap cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                Play Solo
              </button>
              <button
                type="button"
                onClick={() => onLaunchGame('core-guardians')}
                className="px-6 py-3.5 rounded-xl bg-[#1A222D]/90 border border-white/14 text-[#F4F1EA] font-display font-bold text-base hover:bg-[#232E3D] transition-colors whitespace-nowrap cursor-pointer"
              >
                Play Duo Co-op
              </button>
              <button
                type="button"
                onClick={onToggleMute}
                className="h-12 w-12 rounded-xl bg-[#1A222D]/85 border border-white/12 flex items-center justify-center text-[#9AA5B4] hover:text-[#F4F1EA] transition-colors cursor-pointer"
                aria-label={muted ? 'Unmute sound effects' : 'Mute sound effects'}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Right: Live Scannable QR Pairing Station */}
          <div className="relative z-10 p-6 sm:p-8 lg:pr-10 flex items-center justify-center lg:justify-end">
            <div className="bg-[#0B0F14]/90 border border-white/12 rounded-2xl p-5 flex flex-col items-center gap-3 min-w-[216px]">
              <QrCodeCanvas value={joinUrl} size={144} />
              <div className="text-center">
                <div className="text-[11px] text-[#9AA5B4]">Scan to play · Room</div>
                <div className="font-mono-tabular text-xl font-bold tracking-[0.24em] text-[#F4F1EA]">
                  {roomCode || '····'}
                </div>
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                {[0, 1, 2, 3].map((i) => {
                  const p = players[i];
                  return (
                    <span
                      key={i}
                      className="w-2.5 h-2.5 rounded-full"
                      style={{
                        backgroundColor: p?.connected
                          ? PLAYER_COLORS[i]
                          : 'rgba(244,241,234,0.16)',
                      }}
                      title={p?.connected ? `P${i + 1}: ${p.name}` : `P${i + 1} open`}
                    />
                  );
                })}
                <span className="font-mono-tabular text-[11px] text-[#9AA5B4] ml-1">
                  {connectedCount}/4 ready
                </span>
              </div>
              {isPrivatePreview && (
                <button
                  type="button"
                  onClick={onOpenPair}
                  className="text-[11px] text-[#F5B73B] hover:text-[#ffd275] underline underline-offset-4 cursor-pointer text-center max-w-[180px]"
                >
                  Preview link · See phone pairing note
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Mobile Filter Tabs */}
        <div className="flex md:hidden items-center gap-1 p-1 bg-[#131922] rounded-xl border border-white/[0.06] self-start">
          {(['all', 'solo', 'duo', 'squad'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveFilter(tab)}
              className={`px-3.5 py-2 text-xs font-semibold rounded-lg capitalize transition-colors ${
                activeFilter === tab
                  ? 'bg-[#F4F1EA] text-[#0B0F14]'
                  : 'text-[#9AA5B4] hover:text-[#F4F1EA]'
              }`}
            >
              {tab === 'all' ? 'All' : tab}
            </button>
          ))}
        </div>

        {/* Game Sections: Solo (1), Duo (2), Squad (3–4 max) */}
        <div className="flex flex-col gap-12">
          {visibleSections.map((section) => {
            const games = GAME_CATALOG.filter((g) => g.section === section.id);
            return (
              <section key={section.id} className="flex flex-col gap-5">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 pb-3 border-b border-white/[0.07]">
                  <div>
                    <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight flex items-baseline gap-3">
                      <span>{section.label}</span>
                      <span className="text-sm font-sans font-normal text-[#9AA5B4]">
                        {section.subtitle}
                      </span>
                    </h2>
                    <p className="text-sm text-[#9AA5B4] mt-1">{section.summary}</p>
                  </div>

                  {section.id === 'squad' && (
                    <button
                      type="button"
                      onClick={() => onLaunchGame('sandbox')}
                      className="text-sm font-medium text-[#F5B73B] hover:text-[#ffd275] flex items-center gap-2 self-start sm:self-auto whitespace-nowrap cursor-pointer"
                    >
                      <Gamepad2 className="w-4 h-4" />
                      Test 4-Phone Pads
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {games.map((game) => (
                    <article
                      key={game.id}
                      className="group rounded-2xl overflow-hidden bg-[#131922] border border-white/[0.08] flex flex-col transition-transform duration-150 hover:-translate-y-0.5"
                    >
                      <div className="relative aspect-video bg-[#0B0F14] overflow-hidden">
                        <img
                          src={game.image}
                          alt={game.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                        {!game.playable && (
                          <div className="absolute inset-0 bg-[#0B0F14]/55" />
                        )}
                      </div>

                      <div className="p-6 flex flex-col flex-1 gap-3">
                        <div className="text-xs text-[#9AA5B4]">
                          {game.playersLabel}
                          <span aria-hidden="true"> · </span>
                          {game.modeNote}
                        </div>

                        <h3 className="font-display text-2xl font-bold tracking-tight">
                          {game.title}
                        </h3>

                        <p className="text-sm text-[#9AA5B4] leading-relaxed flex-1">
                          {game.tagline}
                        </p>

                        <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-4">
                          {game.playable && game.gameId ? (
                            <button
                              type="button"
                              onClick={() => onLaunchGame(game.gameId!)}
                              className="px-5 py-2.5 rounded-lg bg-[#F4F1EA] text-[#0B0F14] text-sm font-semibold flex items-center gap-2 hover:bg-white transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <Play className="w-3.5 h-3.5 fill-current" />
                              Play now
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onLaunchGame('sandbox')}
                              className="px-5 py-2.5 rounded-lg bg-[#1A222D] text-[#F4F1EA] text-sm font-medium hover:bg-[#253040] transition-colors cursor-pointer whitespace-nowrap"
                            >
                              Test controllers
                            </button>
                          )}

                          <span className="text-xs text-[#9AA5B4] truncate">
                            {game.playable ? 'Ready' : 'Coming soon'}
                          </span>
                        </div>
                      </div>
                    </article>
                  ))}

                  {/* Quick TV Pairing Slot Card in Squad view */}
                  {section.id === 'squad' && (
                    <div className="rounded-2xl bg-[#11161F] border border-dashed border-white/12 p-6 flex flex-col justify-between gap-5">
                      <div>
                        <div className="text-xs text-[#9AA5B4]">Live controller roster</div>
                        <h3 className="font-display text-xl font-bold mt-1">
                          Ready for up to 4 phones
                        </h3>
                        <p className="text-sm text-[#9AA5B4] mt-2 leading-relaxed">
                          Each phone automatically locks to P1–P4 and reconnects to the same slot
                          if the screen turns off.
                        </p>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        {[0, 1, 2, 3].map((slot) => {
                          const p = players[slot];
                          const color = PLAYER_COLORS[slot];
                          return (
                            <div
                              key={slot}
                              className="px-3 py-2.5 rounded-lg bg-[#0B0F14] border border-white/[0.06] flex items-center gap-2 min-w-0"
                            >
                              <span
                                className="w-2 h-2 rounded-full shrink-0"
                                style={{
                                  backgroundColor: p?.connected
                                    ? color
                                    : 'rgba(244,241,234,0.16)',
                                }}
                              />
                              <span
                                className="font-mono-tabular text-xs font-bold shrink-0"
                                style={{ color: p?.connected ? color : '#6A7688' }}
                              >
                                P{slot + 1}
                              </span>
                              <span className="text-xs text-[#9AA5B4] truncate">
                                {p?.connected ? p.name : 'Open'}
                              </span>
                            </div>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={onOpenPair}
                        className="w-full py-2.5 rounded-lg bg-[#1A222D] text-[#F4F1EA] text-sm font-medium hover:bg-[#243040] transition-colors cursor-pointer"
                      >
                        Open QR pairing
                      </button>
                    </div>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </main>
    </div>
  );
}
