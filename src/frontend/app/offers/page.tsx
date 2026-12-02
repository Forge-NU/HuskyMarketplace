import { Suspense } from "react";
import Offers from "@/components/offers/Offers";
export default function OffersPage() {
  return (
    <Suspense>
      <Offers />
    </Suspense>
  );
}
