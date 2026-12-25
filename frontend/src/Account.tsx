import { useState, useRef, useEffect, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { X } from "lucide-react";
import { api, type User } from "./api";
import { Button } from "./components/ui/button";
export function Modal({
  children,
  close,
}: {
  children: ReactNode;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} onCancel={close}>
      <Button
        variant="ghost"
        className="absolute right-3 top-3"
        aria-label="Close"
        onClick={close}
      >
        <X />
      </Button>
      {children}
    </dialog>
  );
}
const labels: Record<string, string> = {
  register: "Create account",
  login: "Sign in",
  verify: "Verify email",
  "resend-verification": "Resend verification",
  "forgot-password": "Send reset link",
  "reset-password": "Reset password",
  profile: "Save profile",
};
export function Account({
  mode,
  set,
  user,
  done,
}: {
  mode: string;
  set: (v: string) => void;
  user?: User | null;
  done: (user: User) => void;
}) {
  const nav = useNavigate();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [address, setAddress] = useState("");
  function change(next: string) {
    if (submitting.current) return;
    setNotice("");
    setError("");
    if (location.hash) nav("/", { replace: true });
    set(next);
  }
  async function submit(ev: React.FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    if (submitting.current) return;
    setError("");
    setNotice("");
    const data = Object.fromEntries(new FormData(ev.currentTarget)) as Record<
      string,
      string
    >;
    if ("name" in data && !(data.name = data.name.trim()))
      return setError("Please enter your name.");
    if ("email" in data) {
      data.email = data.email.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(data.email))
        return setError("Please enter a valid email address.");
    }
    if ("password" in data) {
      if (!data.password.trim()) return setError("Please enter your password.");
      if (
        mode !== "login" &&
        (Array.from(data.password).length < 10 ||
          Array.from(data.password).length > 128)
      )
        return setError("Password must be 10 to 128 characters.");
    }
    submitting.current = true;
    setBusy(true);
    try {
      if (mode === "profile" || mode === "login") {
        const result =
          mode === "profile"
            ? await api<User>("users/me", data, "PATCH")
            : await api<User>("auth/login", data);
        done(result);
        return;
      }
      if (mode === "verify" || mode === "reset-password")
        data.token = location.hash.split("/")[1] || "";
      const result = await api<{
        message: string;
        instructions?: string;
        email?: string;
      }>("auth/" + mode, data);
      setAddress(result.email || data.email || address);
      toast.success(result.message);
      setNotice(
        [result.message, result.instructions].filter(Boolean).join(" "),
      );
      if (mode === "reset-password") {
        localStorage.accountChanged = String(Date.now());
      }
      if (location.hash) nav("/", { replace: true });
      set("login");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal close={() => change("")}>
      <img width="56" alt="" src="/bot.svg" />
      <h2>{mode === "profile" ? "Your profile" : labels[mode]}</h2>
      {mode === "profile" && <p>{user?.email}</p>}
      {mode === "verify" && <p>Confirm your registration password.</p>}
      {notice && <p role="status">{notice}</p>}
      <form key={mode} noValidate onSubmit={submit} aria-busy={busy}>
        {["profile", "register"].includes(mode) && (
          <label>
            Given name
            <input
              required
              name="name"
              autoComplete="given-name"
              maxLength={80}
              defaultValue={user?.name}
            />
          </label>
        )}
        {[
          "register",
          "login",
          "forgot-password",
          "resend-verification",
        ].includes(mode) && (
          <label>
            Email
            <input
              required
              type="email"
              name="email"
              autoComplete={mode === "login" ? "username" : "email"}
              value={address}
              onChange={(ev) => setAddress(ev.target.value)}
            />
          </label>
        )}
        {["register", "login", "verify", "reset-password"].includes(mode) && (
          <label>
            Password
            <input
              name="password"
              type="password"
              required
              placeholder="At least 10 characters"
              autoComplete={
                mode === "login" || mode === "verify"
                  ? "current-password"
                  : "new-password"
              }
            />
          </label>
        )}
        {error && <p role="alert">{error}</p>}
        <Button type="submit" disabled={busy} className="w-full">
          {busy ? "Please wait..." : labels[mode]}
        </Button>
      </form>
      {mode === "profile" ? (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api("auth/logout", {});
              localStorage.accountChanged = String(Date.now());
              location.replace("/");
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          Sign out
        </Button>
      ) : (
        <>
          <div className="flex justify-between mt-3">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => change(mode === "login" ? "register" : "login")}
            >
              {mode === "login" ? "Create account" : "Sign in"}
            </Button>
            {mode === "login" && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => change("forgot-password")}
              >
                Forgot password?
              </Button>
            )}
          </div>
          {mode === "login" && (
            <Button
              className="w-full"
              variant="ghost"
              disabled={busy}
              onClick={() => change("resend-verification")}
            >
              Resend verification
            </Button>
          )}
        </>
      )}
    </Modal>
  );
}
