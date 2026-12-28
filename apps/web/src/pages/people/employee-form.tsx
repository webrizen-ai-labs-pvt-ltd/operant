import { can } from "@operant/core";
import { Button, Checkbox, DateInput, Dialog, DialogContent, Field, Input, Select } from "@operant/ui";
import { useQuery } from "@tanstack/react-query";
import { Plus, UserPlus } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { api, errorText } from "../../lib/api.ts";
import {
  EMPLOYMENT_LABEL,
  type Employee,
  type EmploymentType,
  formatDate,
  PEOPLE_KEYS,
  useApiMutation,
  useDepartments,
  useEmployees,
  useOnboardingTemplates,
} from "../../lib/people.ts";
import { useViewer } from "../../lib/viewer.ts";
import { DepartmentDialog } from "./structure.tsx";

type Via = "operant" | "webrizen";

/** What happened after "Add employee": each step is reported on its own, so one failing doesn't hide the rest. */
interface Saved {
  id: string;
  done: string[];
  failed: string[];
  link: string | null;
}

interface FormState {
  fullName: string;
  workEmail: string;
  jobTitle: string;
  departmentId: string;
  managerId: string;
  employmentType: EmploymentType;
  joinDate: string;
  location: string;
  phone: string;
  birthday: string;
}

const empty: FormState = {
  fullName: "",
  workEmail: "",
  jobTitle: "",
  departmentId: "",
  managerId: "",
  employmentType: "full_time",
  joinDate: new Date().toISOString().slice(0, 10),
  location: "",
  phone: "",
  birthday: "",
};

const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

/**
 * Adds a manager while adding someone else. A manager is an employee others report to, so this
 * creates their profile with the essentials; the rest can be filled in from it later.
 */
function NewManagerDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [fullName, setFullName] = useState("");
  const [workEmail, setWorkEmail] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [errors, setErrors] = useState<{ fullName?: string; workEmail?: string }>({});
  const save = useApiMutation(
    () =>
      api<{ employee: { id: string } }>("employees", {
        method: "POST",
        body: JSON.stringify({ fullName: fullName.trim(), workEmail: workEmail.trim() || null, jobTitle: jobTitle.trim() || null }),
      }),
    {
      invalidate: PEOPLE_KEYS,
      success: "Manager created",
      onSuccess: (r) => {
        onCreated(r.employee.id);
        onClose();
      },
    },
  );
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!fullName.trim()) next.fullName = "Enter a name";
    if (workEmail.trim() && !isEmail(workEmail.trim())) next.workEmail = "Enter a valid email";
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate(undefined);
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title="New manager"
        icon={UserPlus}
        initialFocus={nameRef}
        description="Adds them to People as an employee, so others can report to them. You can complete their profile and invite them later."
        footer={
          <>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" form="new-manager-form" variant="primary" disabled={save.isPending}>
              {save.isPending ? "Creating…" : "Create"}
            </Button>
          </>
        }
      >
        <form id="new-manager-form" onSubmit={submit} className="grid gap-4" noValidate>
          <Field label="Full name" error={errors.fullName}>
            <Input ref={nameRef} value={fullName} onChange={(e) => (setFullName(e.target.value), setErrors((x) => ({ ...x, fullName: undefined })))} autoFocus maxLength={120} />
          </Field>
          <Field label="Work email" error={errors.workEmail}>
            <Input
              type="email"
              value={workEmail}
              onChange={(e) => (setWorkEmail(e.target.value), setErrors((x) => ({ ...x, workEmail: undefined })))}
              placeholder="name@company.com"
            />
          </Field>
          <Field label="Job title">
            <Input value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="Engineering manager" maxLength={120} />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Create or edit an employee. `employee` given = edit mode. */
export function EmployeeFormDialog({
  open,
  onOpenChange,
  employee,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee?: Employee & { phone?: string | null; birthday?: string | null };
  onSaved?: (id: string) => void;
}) {
  const initial: FormState = employee
    ? {
        fullName: employee.fullName,
        workEmail: employee.workEmail ?? "",
        jobTitle: employee.jobTitle ?? "",
        departmentId: employee.departmentId ?? "",
        managerId: employee.managerId ?? "",
        employmentType: employee.employmentType,
        joinDate: employee.joinDate ?? "",
        location: employee.location ?? "",
        phone: employee.phone ?? "",
        birthday: employee.birthday ?? "",
      }
    : empty;
  const [form, setForm] = useState<FormState>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState, string>>>({});
  const me = useViewer();
  // Departments and managers can be created without leaving the form, e.g. when setting up a new organization.
  const [adding, setAdding] = useState<"department" | "manager" | null>(null);
  const { data: depts } = useDepartments();
  const { data: people } = useEmployees();

  // Adding someone can also invite them and start their onboarding, in one go.
  const creating = !employee;
  const { data: inviteOptions } = useQuery({
    queryKey: ["invite-roles"],
    queryFn: () => api<{ roles: { id: string; name: string; isDefault: boolean }[]; methods: Via[] }>("employees/invite-roles"),
    enabled: creating && open,
    staleTime: 60_000,
  });
  const { data: templateData } = useOnboardingTemplates();
  const templates = creating ? (templateData?.templates ?? []) : [];
  const [invite, setInvite] = useState(true);
  const [role, setRole] = useState<string | null>(null);
  const [via, setVia] = useState<Via | null>(null);
  const [onboard, setOnboard] = useState(true);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const inviteRole = role ?? inviteOptions?.roles[0]?.id ?? null;
  const inviteVia = via ?? inviteOptions?.methods[0] ?? "operant";
  const template = templateId ?? templates[0]?.id ?? null;
  const willInvite = creating && invite && Boolean(form.workEmail.trim());
  const willOnboard = creating && onboard && Boolean(template);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setForm((f) => ({ ...f, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const save = useApiMutation(
    async (f: FormState): Promise<Saved> => {
      const body = {
        fullName: f.fullName,
        workEmail: f.workEmail || null,
        jobTitle: f.jobTitle || null,
        departmentId: f.departmentId || null,
        managerId: f.managerId || null,
        employmentType: f.employmentType,
        joinDate: f.joinDate || null,
        location: f.location || null,
        phone: f.phone || null,
        birthday: f.birthday || null,
      };
      if (employee) {
        await api(`employees/${employee.id}`, { method: "PATCH", body: JSON.stringify(body) });
        return { id: employee.id, done: [], failed: [], link: null };
      }
      const res = await api<{ employee: { id: string } }>("employees", { method: "POST", body: JSON.stringify(body) });
      const saved: Saved = { id: res.employee.id, done: [], failed: [], link: null };
      // Onboarding first, so the invitation can welcome them to it.
      if (willOnboard) {
        try {
          await api("onboarding/runs", {
            method: "POST",
            body: JSON.stringify({ employeeId: saved.id, templateId: template, startDate: f.joinDate || new Date().toISOString().slice(0, 10) }),
          });
          saved.done.push("onboarding started");
        } catch (err) {
          saved.failed.push(`Onboarding didn't start: ${errorText(err)}`);
        }
      }
      if (willInvite) {
        try {
          const r = await api<{ link?: string; emailed?: boolean }>(`employees/${saved.id}/invite`, {
            method: "POST",
            body: JSON.stringify({ ...(inviteRole ? { role: inviteRole } : {}), via: inviteVia }),
          });
          saved.done.push(r.emailed === false ? "invitation ready" : "invitation sent");
          if (r.link && r.emailed === false) saved.link = r.link;
        } catch (err) {
          saved.failed.push(`The invitation didn't go out: ${errorText(err)}`);
        }
      }
      return saved;
    },
    {
      invalidate: [...PEOPLE_KEYS, "onboarding-runs", "onboarding-my-items", "invitations"],
      onSuccess: (saved) => {
        const name = form.fullName.trim();
        if (employee) toast.success("Profile updated");
        else {
          const steps = saved.done.length ? `, ${saved.done.join(" and ")}` : "";
          toast.success(`${name} added${steps}`, {
            ...(saved.link
              ? {
                  description: "Email isn't set up here, so send them the invitation link yourself.",
                  action: { label: "Copy link", onClick: () => void navigator.clipboard.writeText(saved.link!).then(() => toast.success("Link copied")) },
                  duration: 20_000,
                }
              : {}),
          });
          for (const f of saved.failed) toast.error(f);
        }
        onOpenChange(false);
        if (!employee) setForm(empty);
        onSaved?.(saved.id);
      },
    },
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: typeof errors = {};
    if (!form.fullName.trim()) next.fullName = "Enter a name";
    if (form.workEmail && !isEmail(form.workEmail)) next.workEmail = "Enter a valid email";
    setErrors(next);
    if (Object.keys(next).length === 0) save.mutate(form);
  };

  const managers = (people?.employees ?? []).filter((p) => p.id !== employee?.id);

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? setForm(initial) : null, onOpenChange(o))}>
      <DialogContent
        title={employee ? "Edit profile" : "Add employee"}
        icon={UserPlus}
        description={employee ? employee.employeeCode : "Add their details, and invite them and start their onboarding in the same step."}
        className="w-[min(640px,calc(100vw-32px))]"
        footer={
          <>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" form="employee-form" variant="primary" disabled={save.isPending}>
              {save.isPending ? "Saving…" : employee ? "Save changes" : willInvite || willOnboard ? "Add and get started" : "Add employee"}
            </Button>
          </>
        }
      >
        <form id="employee-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <Field label="Full name" error={errors.fullName} className="sm:col-span-2">
            <Input value={form.fullName} onChange={(e) => set("fullName", e.target.value)} autoFocus maxLength={120} />
          </Field>
          <Field label="Work email" error={errors.workEmail}>
            <Input type="email" value={form.workEmail} onChange={(e) => set("workEmail", e.target.value)} placeholder="name@company.com" />
          </Field>
          <Field label="Job title">
            <Input value={form.jobTitle} onChange={(e) => set("jobTitle", e.target.value)} placeholder="Senior designer" maxLength={120} />
          </Field>
          <div className="space-y-2">
            <Field label="Department">
              <Select value={form.departmentId} onChange={(e) => set("departmentId", e.target.value)}>
                <option value="">No department</option>
                {depts?.departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </Select>
            </Field>
            {creating && can(me.org.permissions, "department", "manage") ? (
              <Button type="button" size="sm" onClick={() => setAdding("department")}>
                <Plus /> Create a new department
              </Button>
            ) : null}
          </div>
          <div className="space-y-2">
            <Field label="Manager">
              <Select value={form.managerId} onChange={(e) => set("managerId", e.target.value)}>
                <option value="">No manager</option>
                {managers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.fullName}
                  </option>
                ))}
              </Select>
            </Field>
            {creating && can(me.org.permissions, "employee", "create") ? (
              <Button type="button" size="sm" onClick={() => setAdding("manager")}>
                <Plus /> Create a new manager
              </Button>
            ) : null}
          </div>
          <Field label="Employment type">
            <Select value={form.employmentType} onChange={(e) => set("employmentType", e.target.value as EmploymentType)}>
              {Object.entries(EMPLOYMENT_LABEL).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Joining date">
            <DateInput value={form.joinDate} onChange={(v) => set("joinDate", v)} />
          </Field>
          <Field label="Location">
            <Input value={form.location} onChange={(e) => set("location", e.target.value)} placeholder="Mumbai" maxLength={120} />
          </Field>
          <Field label="Phone" hint="Visible to HR and the employee only">
            <Input type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+91 98765 43210" maxLength={32} />
          </Field>
          <Field label="Birthday" hint="Visible to HR and the employee only">
            <DateInput value={form.birthday} onChange={(v) => set("birthday", v)} />
          </Field>

          {creating ? (
            <fieldset className="space-y-4 rounded-lg border border-secondary p-4 sm:col-span-2">
              <legend className="px-1 text-sm font-semibold text-primary">Getting started</legend>
              <div className="space-y-3">
                <Checkbox
                  label="Invite them to sign in to Operant"
                  hint={
                    !form.workEmail.trim()
                      ? "Add a work email to invite them."
                      : inviteVia === "webrizen"
                        ? `Webrizen emails ${form.workEmail.trim()} an invitation to your organization.`
                        : `We email ${form.workEmail.trim()} a welcome with a link to set their password.`
                  }
                  isSelected={willInvite}
                  isDisabled={!form.workEmail.trim()}
                  onChange={setInvite}
                />
                {willInvite ? (
                  <div className="grid gap-3 pl-7 sm:grid-cols-2">
                    <Field label="Role" hint="What they can do in Operant.">
                      <Select value={inviteRole ?? ""} onChange={(e) => setRole(e.target.value)}>
                        {(inviteOptions?.roles ?? []).map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    {(inviteOptions?.methods.length ?? 0) > 1 ? (
                      <Field label="Sign in with">
                        <Select value={inviteVia} onChange={(e) => setVia(e.target.value as Via)}>
                          <option value="operant">Email and password</option>
                          <option value="webrizen">Webrizen account</option>
                        </Select>
                      </Field>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <div className="space-y-3">
                <Checkbox
                  label="Start onboarding"
                  hint={
                    templates.length
                      ? `Their checklist starts on ${form.joinDate ? formatDate(form.joinDate, { day: "numeric", month: "long" }) : "today"}. Steps go to them and their manager.`
                      : "Create an onboarding checklist under People → Onboarding first."
                  }
                  isSelected={willOnboard}
                  isDisabled={!templates.length}
                  onChange={setOnboard}
                />
                {willOnboard && templates.length > 1 ? (
                  <div className="pl-7 sm:w-1/2">
                    <Field label="Checklist">
                      <Select value={template ?? ""} onChange={(e) => setTemplateId(e.target.value)}>
                        {templates.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  </div>
                ) : null}
              </div>
            </fieldset>
          ) : null}
        </form>
        {/* Outside the form, so submitting one of these never submits the employee. */}
        {adding === "department" ? <DepartmentDialog open onOpenChange={(o) => !o && setAdding(null)} onCreated={(id) => set("departmentId", id)} /> : null}
        {adding === "manager" ? <NewManagerDialog onClose={() => setAdding(null)} onCreated={(id) => set("managerId", id)} /> : null}
      </DialogContent>
    </Dialog>
  );
}
