import type { Metadata } from "next";
import { ManageAssignment } from "../../../../../components/teaching/ManageAssignment";

export const metadata: Metadata = {
  title: "Správa zadání",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default async function ManagePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 lg:px-10">
      <ManageAssignment id={id} />
    </div>
  );
}
