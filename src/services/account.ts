import { api, usingApi } from "./api";
import { usePortal } from "../stores/portal";
import type { User } from "../types";
import type { AuthService } from "./contracts";
const newUser = (id: string, name: string, email: string): User => ({
  id,
  name,
  email,
  target: "January session",
});
function remembered(id: string, name: string, email: string) {
  return usePortal.getState().profiles[id]?.user ?? newUser(id, name, email);
}
export function demoUser() {
  return remembered("demo", "Arun", "demo@rankbit.test");
}
export const mockAccount: AuthService & { google(): User } = {
  async signIn(email: string, password: string) {
    if(usingApi)return api<User>("/api/auth/login","POST",{email,password});
    const user =
      usePortal.getState().profiles[email.trim().toLowerCase()]?.user;
    if (!user || password.length < 6)
      throw new Error(
        "Create a local mock account first, or use the demo account.",
      );
    return user;
  },
  async signUp(name: string, email: string, password: string) {
    if(usingApi)return api<User>("/api/auth/register","POST",{name,email,password,consent:true});
    const id = email.trim().toLowerCase();
    if (!name.trim()) throw new Error("Enter your name.");
    if (usePortal.getState().profiles[id])
      throw new Error("This local account already exists.");
    return newUser(id, name.trim(), id);
  },
  async reset(_email: string) {},
  google: () =>
    remembered("mock-google", "Google Student", "google-demo@rankbit.test"),
};
