import { digest } from './pairs';

interface Replacement {
  source: string;
  target: string;
  result: string;
  confirmSource(): Promise<string>;
  confirmTarget(): Promise<string>;
  backup(): Promise<void>;
  process(transform: (current: string) => string): Promise<unknown>;
}

export async function replaceVersion(change: Replacement) {
  const stale = () => Error('Версия изменилась. Проверьте оба холста и повторите преобразование.');
  if ((await change.confirmSource()) !== change.source || (await change.confirmTarget()) !== change.target)
    throw stale();
  await change.backup();
  if ((await change.confirmSource()) !== change.source) throw stale();
  await change.process((current) => {
    if (digest(current) !== change.target) throw stale();
    return change.result;
  });
  if ((await change.confirmTarget()) !== digest(change.result))
    throw Error('Результат записи не подтверждён. Предыдущая версия есть в черновиках.');
}
