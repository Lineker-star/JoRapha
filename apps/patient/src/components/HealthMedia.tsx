import type { ContentItem } from '@jorapha/domain';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Text, View } from 'react-native';

import { megabytes } from '../lib/healthMedia';
import { downloadMedia, keptMedia } from '../lib/healthMediaStore';
import { Message, PrimaryButton, SecondaryButton } from './ui';

type State =
  | { kind: 'idle' }
  | { kind: 'downloading' }
  | { kind: 'ready'; uri: string }
  | { kind: 'failed'; reason: 'failed' | 'damaged' };

/**
 * One approved recording: downloaded only when asked (size shown first), played only once its checksum matched the
 * approved one, and then playable without a connection while the item may be shown.
 */
export function HealthMedia({ item }: { item: ContentItem }) {
  const { t } = useTranslation();
  const [state, setState] = useState<State>(() => {
    try {
      const kept = keptMedia(item);
      return kept ? { kind: 'ready', uri: kept.uri } : { kind: 'idle' };
    } catch {
      return { kind: 'idle' };
    }
  });
  const size = megabytes(item.byte_size);

  function download() {
    setState({ kind: 'downloading' });
    downloadMedia(item).then(
      (file) => setState({ kind: 'ready', uri: file.uri }),
      (error: unknown) =>
        setState({
          kind: 'failed',
          reason: error instanceof Error && error.message === 'damaged' ? 'damaged' : 'failed',
        }),
    );
  }

  if (state.kind === 'ready')
    return item.kind === 'video' ? <VideoPlay uri={state.uri} /> : <AudioPlay uri={state.uri} />;
  return (
    <View className="gap-2">
      {state.kind === 'failed' ? (
        <Message tone="error">
          {t(
            state.reason === 'damaged'
              ? 'content.packs.damaged'
              : 'mobile.app.health.downloadFailed',
          )}
        </Message>
      ) : null}
      {size ? (
        <Text className="text-sm text-ink-600">{t('mobile.app.health.size', { size })}</Text>
      ) : null}
      <PrimaryButton
        label={t(
          state.kind === 'downloading'
            ? 'mobile.app.health.downloading'
            : item.kind === 'video'
              ? 'content.packs.load.video'
              : 'content.packs.load.audio',
        )}
        disabled={state.kind === 'downloading'}
        onPress={download}
      />
    </View>
  );
}

function AudioPlay({ uri }: { uri: string }) {
  const { t } = useTranslation();
  const player = useAudioPlayer({ uri });
  const status = useAudioPlayerStatus(player);
  const atEnd = status.duration > 0 && status.currentTime >= status.duration - 0.5;
  return (
    <View className="flex-row gap-2">
      <View className="flex-1">
        <PrimaryButton
          label={t(status.playing ? 'mobile.app.health.pause' : 'mobile.app.health.play')}
          onPress={() => {
            if (status.playing) {
              player.pause();
              return;
            }
            if (atEnd) void player.seekTo(0);
            player.play();
          }}
        />
      </View>
      <View className="flex-1">
        <SecondaryButton
          label={t('mobile.app.health.restart')}
          onPress={() => {
            void player.seekTo(0);
            player.play();
          }}
        />
      </View>
    </View>
  );
}

function VideoPlay({ uri }: { uri: string }) {
  const player = useVideoPlayer({ uri });
  return (
    <VideoView
      player={player}
      nativeControls
      allowsPictureInPicture={false}
      style={{ width: '100%', aspectRatio: 16 / 9 }}
    />
  );
}
