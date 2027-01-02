import { useEffect, useState } from "react";

// The value once it has stopped changing: the admin preview would otherwise load a page for every key typed.
export function useSettled(value: string): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 800);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}
