import type { SimulationState } from "../../lib/simulation/types";
import type { DemoRole } from "../../lib/shared-case";
import { PassengerCases } from "./PassengerCases";

export function AffectedPassengers({
  state,
  role,
  onOfferNewFlight,
}: {
  state: SimulationState;
  role: DemoRole;
  onOfferNewFlight: (passengerId: string) => void;
}) {
  return <PassengerCases state={state} role={role} mode="affected" onOfferNewFlight={onOfferNewFlight} />;
}
