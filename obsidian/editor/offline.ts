import { h, ref } from 'vue';

// Only the file build resolves the web-only services to these capabilities.
const unavailable = () => Promise.reject(new Error('Доступно в Q Space'));
export const canvas = { get: unavailable };
export const textDocuments = canvas;
export const htmlDocuments = canvas;
export const uploadImage = unavailable;
export const resolveCanvasImageUrl = () => '';
export const registerBackHandler = () => () => {};
export const effectiveTheme = ref('dark');
export const useTheme = () => ({ effectiveTheme });
export default { render: () => h('div', 'Доска доступна в Q Space') };
