import { queryOptions, useQuery } from "@tanstack/react-query";
import { fetchAudio, type Playable } from "../lib/api";
import { waveform, type Slice } from "../lib/waveform";

const SLICES = 160;

// Decoding needs no running context: an offline one reads the FLAC without a user gesture.
async function decode(url: string): Promise<{ buffer: AudioBuffer; slices: Slice[] }> {
  const data = await fetchAudio(url);
  const buffer = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(data);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) =>
    buffer.getChannelData(i),
  );
  return { buffer, slices: waveform(channels, SLICES) };
}

/** The query of a render's decoded audio and outline: a render never changes, nor does it. */
export function renderAudioQuery(render: Playable) {
  return queryOptions({
    queryKey: ["render-audio", render.audio_url],
    queryFn: () => decode(render.audio_url),
    staleTime: Infinity,
    gcTime: 10 * 60_000,
  });
}

/** A render's audio, decoded, and its outline; fetched now only when `eager`. */
export function useRenderAudio(render: Playable, eager: boolean) {
  return useQuery({ ...renderAudioQuery(render), enabled: eager });
}
