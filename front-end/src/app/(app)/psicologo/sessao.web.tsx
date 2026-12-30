import { useLocalSearchParams } from "expo-router";
import { Calendar } from "../../../features/office/Calendar.web";
import { AccessList, Finance, Hours } from "../../../features/office/Administration.web";
import { PsychologistSessionScreen } from "../../../features/psychologist/screens/PsychologistSessionScreen";

export default function Dashboard() {
  const { modo, aba } = useLocalSearchParams();
  if (modo === "original") return <PsychologistSessionScreen />;
  if (aba === "horarios") return <Hours />;
  if (aba === "financeiro") return <Finance />;
  if (aba === "acessos") return <AccessList />;
  return <Calendar overview />;
}
