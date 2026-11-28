import type { SimulationState } from "../../lib/simulation/types";
import type { DemoRole } from "../../lib/shared-case";
import { PassengerCases } from "./PassengerCases";

export function AffectedPassengers({
  state,
  role,
  onOfferNewFlight,
  onOpenRebooking,
  onOpenMessages,
  initialBucket,
}: {
  state: SimulationState;
  role: DemoRole;
  onOfferNewFlight: (passengerId: string) => void;
  onOpenRebooking?: () => void;
  onOpenMessages?: (passengerId: string) => void;
  initialBucket?: "all" | "action" | "clear" | "rebooked";
}) {
  return (
    <PassengerCases
      state={state}
      role={role}
      mode="affected"
      onOfferNewFlight={onOfferNewFlight}
      onOpenRebooking={onOpenRebooking}
      onOpenMessages={onOpenMessages}
      initialBucket={initialBucket}
    />
  );
}
