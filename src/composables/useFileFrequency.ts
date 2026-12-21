import { inject, provide, type InjectionKey } from 'vue';
import { useOpenFrequency } from './useOpenFrequency';

function fileKey(type: string, id?: string | null) {
  return type && id ? `${type === 'file' ? 'drive-file' : type}:${id}` : '';
}

export function useFileFrequency(userId: () => string | undefined) {
  const { record, frequency } = useOpenFrequency(userId, 'file', import.meta.env.VITE_QSPACE_FILE_FREQUENCY_ENABLED === '1');
  function recordFileOpen(type: string, id?: string | null) {
    record(fileKey(type, id));
  }
  function fileAccent(type: string, id?: string | null) {
    const visit = frequency(fileKey(type, id));
    if (!visit) return {};
    return {
      'data-file-opens': visit.count,
      style: { '--file-heat': visit.heat, '--tile-fill': visit.fill },
    };
  }
  return { recordFileOpen, fileAccent };
}

const key: InjectionKey<ReturnType<typeof useFileFrequency>> = Symbol('fileFrequency');

export function provideFileFrequency(userId: () => string | undefined) {
  const api = useFileFrequency(userId);
  provide(key, api);
  return api;
}

export function useFileAccent() {
  return inject(key, null)?.fileAccent ?? (() => ({}));
}

export function useRecordFileOpen() {
  return inject(key, null)?.recordFileOpen ?? (() => {});
}
