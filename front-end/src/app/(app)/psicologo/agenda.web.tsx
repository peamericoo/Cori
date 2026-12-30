import { useLocalSearchParams } from "expo-router";
import { Calendar } from "../../../features/office/Calendar.web";
import { PsychologistAgendaScreen } from "../../../features/sessions/screens/PsychologistAgendaScreen";

export default function Schedule() {
  const { modo } = useLocalSearchParams();
  return modo === "original" ? <PsychologistAgendaScreen /> : <Calendar />;
}
