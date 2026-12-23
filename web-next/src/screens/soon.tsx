import { Page } from "@/components/motion";
import { Header } from "@/components/shell";
import { Button, Empty } from "@/components/ui";
import { useNavigate } from "react-router";

export default function Soon() {
  const nav = useNavigate();
  return (
    <Page>
      <Header title="Coming across" back />
      <Empty icon="construction" title="This part is being rebuilt" body="It still works in the previous app while the new one catches up." action={<Button variant="secondary" onClick={() => nav("/")}>Back home</Button>} />
    </Page>
  );
}
