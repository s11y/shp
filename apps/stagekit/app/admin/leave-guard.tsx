import { Button } from "@shp/ui";
import { AlertDialog } from "@shp/ui/confirm";
import { useBlocker } from "react-router";

// Asks before unsaved changes are lost to another screen. A reload or a closed tab does not ask: the browser
// would show a dialog of its own.
export function LeaveGuard({ dirty }: { dirty: boolean }) {
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  if (blocker.state !== "blocked") return null;
  return (
    <AlertDialog
      onClose={() => blocker.reset()}
      title="未保存の変更があります"
      action={<Button variant="destroy" onClick={() => blocker.proceed()}>移動する</Button>}
    >
      保存せずに移動しますか？
    </AlertDialog>
  );
}
