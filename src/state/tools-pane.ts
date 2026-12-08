import { createSignal } from "solid-js";

const [open, setOpen] = createSignal(false);

export const toolsPaneOpen = open;
export const setToolsPaneOpen = setOpen;
