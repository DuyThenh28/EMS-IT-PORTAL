import { redirect } from "next/navigation";

export default function ApprovalsIndex() {
  redirect("/approvals/pending");
}
