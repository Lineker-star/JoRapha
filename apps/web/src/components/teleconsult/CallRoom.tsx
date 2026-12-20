'use client';

import type { ConnectionQuality, Room } from 'livekit-client';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { getCallToken } from '@/lib/teleconsult/actions';
import { type CallError, type ConnectionHint, prefersAudioOnly } from '@/lib/teleconsult/rules';

type Phase = 'idle' | 'connecting' | 'connected' | 'reconnecting' | 'ended';
type Quality = 'excellent' | 'good' | 'poor' | 'lost' | 'unknown';

const QUALITY_STYLE: Record<Quality, string> = {
  excellent: 'bg-brand-100 text-brand-900',
  good: 'bg-brand-100 text-brand-900',
  poor: 'bg-amber-100 text-amber-900',
  lost: 'bg-red-100 text-red-900',
  unknown: 'bg-slate-100 text-ink-700',
};

function connection(): ConnectionHint | undefined {
  return (navigator as Navigator & { connection?: ConnectionHint }).connection;
}

/**
 * The video/audio room. The token comes from the livekit-token Edge Function (the database checks who and when).
 * Starts with audio only on a weak network, keeps the video small, reconnects by itself, and always offers
 * "switch to audio" and "continue by chat". Nothing is recorded.
 */
export function CallRoom({
  appointmentId,
  channel,
  messagesHref,
}: {
  appointmentId: string;
  channel: 'video' | 'audio';
  messagesHref: string;
}) {
  const t = useTranslations('teleconsult');
  const [phase, setPhase] = useState<Phase>('idle');
  const [error, setError] = useState<CallError | 'devices' | null>(null);
  const [quality, setQuality] = useState<Quality>('unknown');
  const [micOn, setMicOn] = useState(true);
  const [videoOn, setVideoOn] = useState(false);
  const [audioOnly, setAudioOnly] = useState(channel === 'audio');
  const [othersHere, setOthersHere] = useState(0);
  const roomRef = useRef<Room | null>(null);
  // Read inside room events, which keep the values of the moment they were attached.
  const audioOnlyRef = useRef(channel === 'audio');
  const remoteRef = useRef<HTMLDivElement>(null);
  const localRef = useRef<HTMLDivElement>(null);

  useEffect(
    () => () => {
      void roomRef.current?.disconnect();
    },
    [],
  );

  async function join() {
    setError(null);
    setPhase('connecting');
    const answer = await getCallToken(appointmentId).catch(() => ({ error: 'tryAgain' as const }));
    if ('error' in answer) {
      setError(answer.error);
      setPhase('idle');
      return;
    }
    const lk = await import('livekit-client');
    const startAudioOnly = channel === 'audio' || prefersAudioOnly(connection());
    setAudioOnly(startAudioOnly);
    audioOnlyRef.current = startAudioOnly;
    const room = new lk.Room({
      adaptiveStream: true,
      dynacast: true,
      videoCaptureDefaults: { resolution: lk.VideoPresets.h360.resolution },
      publishDefaults: { simulcast: true, dtx: true, red: true },
    });
    roomRef.current = room;

    const refreshOthers = () => setOthersHere(room.remoteParticipants.size);
    room
      .on(lk.RoomEvent.TrackSubscribed, (track, publication) => {
        // Sound only: the other side's video is not even received, which is the point on a weak network.
        if (track.kind === lk.Track.Kind.Video && audioOnlyRef.current) {
          publication.setSubscribed(false);
          return;
        }
        const el = track.attach();
        if (track.kind === lk.Track.Kind.Video) {
          el.className = 'h-full w-full rounded-2xl bg-black object-contain';
        }
        remoteRef.current?.appendChild(el);
      })
      .on(lk.RoomEvent.TrackUnsubscribed, (track) => {
        track.detach().forEach((el) => el.remove());
      })
      .on(lk.RoomEvent.LocalTrackPublished, (publication) => {
        if (publication.track?.kind === lk.Track.Kind.Video && localRef.current) {
          const el = publication.track.attach();
          el.className = 'h-full w-full rounded-xl object-cover';
          localRef.current.replaceChildren(el);
        }
      })
      .on(lk.RoomEvent.LocalTrackUnpublished, (publication) => {
        publication.track?.detach().forEach((el) => el.remove());
      })
      .on(lk.RoomEvent.ConnectionQualityChanged, (q: ConnectionQuality, participant) => {
        if (participant.isLocal) setQuality(q as Quality);
      })
      .on(lk.RoomEvent.Reconnecting, () => setPhase('reconnecting'))
      .on(lk.RoomEvent.Reconnected, () => setPhase('connected'))
      .on(lk.RoomEvent.Disconnected, () => {
        setPhase('ended');
        setOthersHere(0);
      })
      .on(lk.RoomEvent.ParticipantConnected, refreshOthers)
      .on(lk.RoomEvent.ParticipantDisconnected, refreshOthers);

    try {
      await room.connect(answer.token.url, answer.token.token);
    } catch {
      roomRef.current = null;
      setError('tryAgain');
      setPhase('idle');
      return;
    }
    setPhase('connected');
    refreshOthers();
    try {
      await room.localParticipant.setMicrophoneEnabled(true);
      setMicOn(true);
    } catch {
      // Not allowed or no microphone: never shown as on.
      setMicOn(false);
      setError('devices');
      return;
    }
    try {
      if (!startAudioOnly) {
        await room.localParticipant.setCameraEnabled(true);
        setVideoOn(true);
      }
    } catch {
      setError('devices');
    }
  }

  /** The button shows what the microphone really does: a failed change leaves it as it was. */
  async function toggleMic() {
    const room = roomRef.current;
    if (!room) return;
    const next = !micOn;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicOn(next);
    } catch {
      setError('devices');
    }
  }

  /** Receive the other side's video again, or stop receiving it. */
  async function receiveVideo(on: boolean) {
    const room = roomRef.current;
    if (!room) return;
    const lk = await import('livekit-client');
    room.remoteParticipants.forEach((p) =>
      p.trackPublications.forEach((pub) => {
        if (pub.kind === lk.Track.Kind.Video) pub.setSubscribed(on);
      }),
    );
  }

  async function toggleVideo() {
    const room = roomRef.current;
    if (!room) return;
    const next = !videoOn;
    try {
      await room.localParticipant.setCameraEnabled(next);
      setVideoOn(next);
      if (next && audioOnlyRef.current) {
        audioOnlyRef.current = false;
        setAudioOnly(false);
        await receiveVideo(true);
      }
    } catch {
      setError('devices');
    }
  }

  /** Stop sending and receiving video: the call continues with sound only. */
  async function switchToAudio() {
    const room = roomRef.current;
    if (!room) return;
    await room.localParticipant.setCameraEnabled(false).catch(() => undefined);
    setVideoOn(false);
    audioOnlyRef.current = true;
    setAudioOnly(true);
    await receiveVideo(false);
  }

  async function leave() {
    await roomRef.current?.disconnect();
    roomRef.current = null;
    setPhase('ended');
  }

  const live = phase === 'connected' || phase === 'reconnecting';

  return (
    <div className="space-y-4">
      <div className="relative aspect-video w-full overflow-hidden rounded-2xl bg-ink-900 text-white">
        <div ref={remoteRef} className="absolute inset-0 flex items-center justify-center" />
        {!live || othersHere === 0 || audioOnly ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <Icon
              name={channel === 'audio' || audioOnly ? 'phone' : 'video'}
              className="h-10 w-10"
            />
            <p className="text-lg font-semibold">
              {phase === 'idle'
                ? t('call.ready')
                : phase === 'connecting'
                  ? t('call.connecting')
                  : phase === 'ended'
                    ? t('call.ended')
                    : othersHere === 0
                      ? t('call.waiting')
                      : t('call.audioOnly')}
            </p>
          </div>
        ) : null}
        {/* One element for the whole call, so the attached preview survives re-renders. */}
        <div
          ref={localRef}
          aria-label={t('call.yourVideo')}
          className={
            live && videoOn
              ? 'absolute right-3 bottom-3 h-24 w-32 overflow-hidden rounded-xl border-2 border-white/70 bg-black'
              : 'hidden'
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-2" aria-live="polite">
        {live ? (
          <span
            className={`rounded-full px-3 py-1 text-sm font-semibold ${QUALITY_STYLE[quality]}`}
          >
            {t(`call.quality.${quality}`)}
          </span>
        ) : null}
        {phase === 'reconnecting' ? (
          <span className="rounded-full bg-amber-100 px-3 py-1 text-sm font-semibold text-amber-900">
            {t('call.reconnecting')}
          </span>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">
          {t(`call.errors.${error}`)}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {!live ? (
          <button
            type="button"
            onClick={() => void join()}
            disabled={phase === 'connecting'}
            className={buttonClass('primary')}
          >
            <Icon name={channel === 'audio' ? 'phone' : 'video'} className="h-5 w-5" />
            {phase === 'ended' ? t('call.rejoin') : t('call.join')}
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void toggleMic()}
              aria-pressed={!micOn}
              className={buttonClass('secondary')}
            >
              {micOn ? t('call.mute') : t('call.unmute')}
            </button>
            {channel === 'video' ? (
              <button
                type="button"
                onClick={() => void toggleVideo()}
                aria-pressed={videoOn}
                className={buttonClass('secondary')}
              >
                {videoOn ? t('call.videoOff') : t('call.videoOn')}
              </button>
            ) : null}
            {channel === 'video' && !audioOnly ? (
              <button
                type="button"
                onClick={() => void switchToAudio()}
                className={buttonClass('secondary')}
              >
                <Icon name="phone" className="h-5 w-5" />
                {t('call.switchToAudio')}
              </button>
            ) : null}
            <button type="button" onClick={() => void leave()} className={buttonClass('danger')}>
              {t('call.leave')}
            </button>
          </>
        )}
        <Link href={messagesHref} className={buttonClass('ghost')}>
          <Icon name="message" className="h-5 w-5" />
          {t('call.continueByChat')}
        </Link>
      </div>
      <p className="text-sm text-ink-600">{t('call.noRecording')}</p>
    </div>
  );
}
