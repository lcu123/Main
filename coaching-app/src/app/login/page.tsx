import { redirect } from "next/navigation";
import { currentUser } from "@/lib/session";
import { LoginForm } from "./LoginForm";
import { Logo } from "@/components/Logo";
import { APP_NAME, APP_TAGLINE } from "@/content/words";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <main className="login">
      <div className="card">
        <div className="row" style={{ marginBottom: "1rem" }}>
          <Logo size={40} />
          <div>
            <h1 style={{ margin: 0 }}>{APP_NAME}</h1>
            <small>{APP_TAGLINE}</small>
          </div>
        </div>
        <LoginForm />
      </div>
    </main>
  );
}
