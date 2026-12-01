import { Suspense } from "react";
import { CodingPage } from "@/features/coding/components/coding-page";

export default function Page() {
  return (
    <Suspense>
      <CodingPage />
    </Suspense>
  );
}
