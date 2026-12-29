import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ConsoleHub } from './components/ConsoleHub';
import { PairModal } from './components/PairModal';
import { PhoneController } from './components/PhoneController';
import { ControllerSandbox } from './games/ControllerSandbox';
import { CoreGuardiansGame } from './games/CoreGuardiansGame';
import { SolarDriftGame } from './games/SolarDriftGame';
import { useHostSocket, type HostCommand } from './hooks/useHostSocket';
import { sfx } from './lib/audio';
import type { GameId } from './types';

function readInitialJoinCode(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const join = params.get('join') || params.get('room') || params.get('controller');
    if (join) return join.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    if (
      params.has('join') ||
      params.has('controller') ||
      window.location.pathname.startsWith('/controller')
    ) {
      return '';
    }
    return null;
  } catch {
    return null;
  }
}

function HostApp() {
  const [activeGame, setActiveGame] = useState<GameId | null>(null);
  const [pairOpen, setPairOpen] = useState(false);
  const [muted, setMuted] = useState(false);

  const externalCommandRef = useRef<((cmd: HostCommand) => void) | null>(null);

  const handlePhoneCommand = useCallback((_slot: number, cmd: HostCommand) => {
    if (externalCommandRef.current) {
      externalCommandRef.current(cmd);
    } else if (cmd === 'back') {
      setActiveGame(null);
    }
  }, []);

  const {
    roomCode,
    joinUrl,
    isPrivatePreview,
    transport,
    connected,
    lanUrls,
    players,
    connectedCount,
    inputsRef,
    sendContext,
    sendHaptic,
    kickPlayer,
  } = useHostSocket({ onCommand: handlePhoneCommand });

  useEffect(() => {
    if (activeGame === null) {
      sendContext({
        mode: 'lobby',
        labelA: 'SELECT',
        labelB: 'BACK',
        phase: 'title',
      });
    }
  }, [activeGame, sendContext]);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      sfx.setMuted(next);
      return next;
    });
  }, []);

  const launchGame = useCallback((id: GameId) => {
    sfx.unlock();
    sfx.uiClick();
    setPairOpen(false);
    setActiveGame(id);
  }, []);

  const exitGame = useCallback(() => {
    sfx.uiClick();
    setActiveGame(null);
  }, []);

  if (activeGame === 'solar-drift') {
    return (
      <SolarDriftGame
        inputsRef={inputsRef}
        players={players}
        sendContext={sendContext}
        sendHaptic={sendHaptic}
        onExit={exitGame}
        muted={muted}
        onToggleMute={toggleMute}
        externalCommandRef={externalCommandRef}
      />
    );
  }

  if (activeGame === 'core-guardians') {
    return (
      <CoreGuardiansGame
        inputsRef={inputsRef}
        players={players}
        sendContext={sendContext}
        sendHaptic={sendHaptic}
        onExit={exitGame}
        muted={muted}
        onToggleMute={toggleMute}
        externalCommandRef={externalCommandRef}
      />
    );
  }

  if (activeGame === 'sandbox') {
    return (
      <>
        <ControllerSandbox
          inputsRef={inputsRef}
          players={players}
          sendContext={sendContext}
          sendHaptic={sendHaptic}
          onExit={exitGame}
          onOpenPair={() => setPairOpen(true)}
        />
        <PairModal
          open={pairOpen}
          onClose={() => setPairOpen(false)}
          roomCode={roomCode}
          joinUrl={joinUrl}
          isPrivatePreview={isPrivatePreview}
          transport={transport}
          connected={connected}
          lanUrls={lanUrls}
          players={players}
          onKick={kickPlayer}
        />
      </>
    );
  }

  return (
    <>
      <ConsoleHub
        roomCode={roomCode}
        joinUrl={joinUrl}
        isPrivatePreview={isPrivatePreview}
        players={players}
        connectedCount={connectedCount}
        muted={muted}
        onToggleMute={toggleMute}
        onOpenPair={() => setPairOpen(true)}
        onLaunchGame={launchGame}
      />
      <PairModal
        open={pairOpen}
        onClose={() => setPairOpen(false)}
        roomCode={roomCode}
        joinUrl={joinUrl}
        isPrivatePreview={isPrivatePreview}
        transport={transport}
        connected={connected}
        lanUrls={lanUrls}
        players={players}
        onKick={kickPlayer}
      />
    </>
  );
}

export default function App() {
  const joinCode = readInitialJoinCode();
  if (joinCode !== null) {
    return <PhoneController initialRoom={joinCode} />;
  }
  return <HostApp />;
}
