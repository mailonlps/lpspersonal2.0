import { LpsPulse } from "@/components/ui/lps-pulse";

export default function Loading() {
  return (
    <div className="flex min-h-[70vh] w-full items-center justify-center">
      <LpsPulse size="lg" label="Sincronizando Sala de Comando" />
    </div>
  );
}
