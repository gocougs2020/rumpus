import type { Theme } from './themes';

/** The app shell supplies the editor screen; the runner only asks for it. This keeps the two apart. */
let open: (theme: Theme, isNew: boolean) => void = () => {};
export const onThemeEditor = (fn: typeof open) => { open = fn; };
export const openThemeEditor = (theme: Theme, isNew: boolean) => open(theme, isNew);
