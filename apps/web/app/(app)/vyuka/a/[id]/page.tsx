import type { Metadata } from "next";
import { StudentAssignment } from "../../../../../components/teaching/StudentAssignment";

export const metadata: Metadata = { title: "Zadání", robots: { index: false } };

export default async function StudentPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <div className="mx-auto max-w-6xl px-5 py-10 lg:px-10">
      <StudentAssignment id={id} />
    </div>
  );
}
