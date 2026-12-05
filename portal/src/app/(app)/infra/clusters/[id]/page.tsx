import { ClusterEditor } from "@/components/macs/infra/clusters";

/** /infra/clusters/new adds one; any other id edits that cluster. */
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ClusterEditor id={id === "new" ? null : id} />;
}
