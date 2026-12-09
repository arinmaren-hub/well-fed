import { useStore } from '../app/store';
import { HINTS, hintDone, markHint, type HintId } from '../domain/personal';

/** Короткая подсказка при первом использовании. Закрывается крестиком или сама исчезает после первого успешного действия. */
export function Hint({ id, show = true }: { id: HintId; show?: boolean }) {
  const { data, update } = useStore();
  if (!show || hintDone(data, id)) return null;
  return (
    <p className="tip small row" style={{ margin: 0, gap: 8, alignItems: 'flex-start' }} data-hint={id}>
      <span className="grow">{HINTS[id]}</span>
      <button className="link-btn" style={{ padding: 0, lineHeight: 1 }} aria-label="Понятно, больше не показывать" onClick={() => update((d) => markHint(d, id))}>×</button>
    </p>
  );
}
