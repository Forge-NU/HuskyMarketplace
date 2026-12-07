import { Suspense } from "react";
import Messenger from "@/components/messages/Messenger";
export default function MessagesPage() {
  return (
    <Suspense>
      <Messenger />
    </Suspense>
  );
}
