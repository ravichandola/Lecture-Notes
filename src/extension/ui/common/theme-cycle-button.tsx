import type {useReadingComfort} from './theme.ts';

const NEXT_ICON = {light: '☾', sepia: '◐', dark: '🔥', ember: '☀'} as const;

/** Quick Light → Sepia → Dark → Ember cycle, shared by the panel, player and Study Studio headers. */
export function ThemeCycleButton({comfort, id}: {comfort: ReturnType<typeof useReadingComfort>; id: string}) {
  const theme = comfort.resolvedTheme;
  return (
    <button
      id={id}
      className="icon-button theme-button"
      type="button"
      onClick={comfort.cycleQuickTheme}
      aria-label={'Cycle theme (current: ' + theme + ')'}
      title={'Theme: ' + theme + ' (click to cycle)'}
    >
      <span aria-hidden="true">{NEXT_ICON[theme]}</span>
    </button>
  );
}
