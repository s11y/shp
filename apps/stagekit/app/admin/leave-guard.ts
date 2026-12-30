import { useEffect } from "react";
import { useBlocker } from "react-router";

// Asks before unsaved changes are lost to another screen. A reload or a closed tab does not ask: the browser
// would show a dialog of its own.
export function useLeaveGuard(dirty: boolean) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("未保存の変更があります。保存せずに移動しますか？")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
}
