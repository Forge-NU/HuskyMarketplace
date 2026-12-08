import { Suspense } from "react";
import MovingBoard from "@/components/moving/MovingBoard";
export default function MovingPage() {
  return (
    <Suspense>
      <MovingBoard />
    </Suspense>
  );
}
