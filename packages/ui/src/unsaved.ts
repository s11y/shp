import { useEffect, useRef, useState } from "react";

const entries = (form: HTMLFormElement) => JSON.stringify([...new FormData(form)]);

// What the form was drawn with, even if something was typed before the scripts ran.
function drawnEntries(form: HTMLFormElement) {
  const copy = form.cloneNode(true) as HTMLFormElement;
  copy.reset();
  return entries(copy);
}

/**
 * Whether the form holds something other than what is stored. Typing a value back makes it false again.
 * A form that stays on the screen after a save passes `saved`, a new object for each save that succeeded.
 */
export function useUnsaved(form: HTMLFormElement | null, saved?: object | null): boolean {
  const [unsaved, setUnsaved] = useState(false);
  const stored = useRef("");
  const sent = useRef("");

  useEffect(() => {
    if (!form) return;
    stored.current = drawnEntries(form);
    const check = () => setUnsaved(entries(form) !== stored.current);
    const onSubmit = () => {
      sent.current = entries(form);
    };
    // A hidden input that a part like DateRangeField writes to has no input event.
    const observer = new MutationObserver(check);
    observer.observe(form, { subtree: true, childList: true, attributes: true, attributeFilter: ["value"] });
    form.addEventListener("input", check);
    form.addEventListener("submit", onSubmit);
    check();
    return () => {
      observer.disconnect();
      form.removeEventListener("input", check);
      form.removeEventListener("submit", onSubmit);
    };
  }, [form]);

  useEffect(() => {
    if (!form || !saved) return;
    // Not what the form holds now: it may have been edited while the save was on its way.
    stored.current = sent.current;
    setUnsaved(entries(form) !== stored.current);
  }, [saved]);

  return unsaved;
}
