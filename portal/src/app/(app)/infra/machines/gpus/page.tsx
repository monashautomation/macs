import { Gpus } from "@/components/macs/gpus";
import { MachineTabs } from "@/components/macs/infra/machines";

export default function Page() {
  return (
    <>
      <MachineTabs />
      <Gpus admin />
    </>
  );
}
