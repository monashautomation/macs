import { MachineTabs } from "@/components/macs/infra/machines";
import { InfraServices } from "@/components/macs/infra/network";

export default function Page() {
  return (
    <>
      <MachineTabs />
      <InfraServices />
    </>
  );
}
