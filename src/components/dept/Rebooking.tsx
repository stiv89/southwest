import type { SimulationState } from "../../lib/simulation/types";
import type { DemoRole } from "../../lib/shared-case";
import { PassengerCases } from "./PassengerCases";

export function Rebooking({
  state,
  role,
  onOfferNewFlight,
  onOpenPassengerDemo,
  initialBucket,
}: {
  state: SimulationState;
  role: DemoRole;
  onOfferNewFlight: (passengerId: string) => void;
  onOpenPassengerDemo?: () => void;
  initialBucket?: "all" | "action" | "clear" | "rebooked";
}) {
  return (
    <PassengerCases
      state={state}
      role={role}
      mode="rebooking"
      onOfferNewFlight={onOfferNewFlight}
      onOpenPassengerDemo={onOpenPassengerDemo}
      initialBucket={initialBucket}
    />
  );
}
