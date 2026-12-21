import { watch } from 'vue';
import { useOpenFrequency } from './useOpenFrequency';

export function useFolderFrequency(userId: () => string | undefined, currentFolder: () => string | null) {
  const enabled = import.meta.env.VITE_QSPACE_FOLDER_FREQUENCY_ENABLED === '1';
  const { record, frequency } = useOpenFrequency(userId, 'folder', enabled);
  if (enabled) {
    watch([userId, currentFolder], ([, folder]) => {
      if (folder) record(folder);
    }, { immediate: true });
  }
  return (id: string) => {
    const visit = frequency(id);
    if (!visit) return {};
    return {
      'data-folder-opens': visit.count,
      style: { '--folder-heat': visit.heat, '--tile-fill': visit.fill },
    };
  };
}
