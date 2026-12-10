import Link from "next/link";
import { Banknote, MapPin } from "lucide-react";
import { CompanyLogo } from "@/components/companies/company-logo";
import { Button } from "@/components/ui/button";
import { EMPLOYMENT_TYPE_LABEL, WORK_MODE_LABEL } from "@/lib/constants/enum-label";
import { PATH } from "@/lib/constants/path";
import type { AssistantJobCard as AssistantJobCardData } from "@/lib/types/assistant";
import type { EmploymentType, WorkMode } from "@/lib/types/job";
import { formatSalaryRange } from "@/lib/utils";

/**
 * A job the assistant attached under its answer. The bot can't apply for
 * the candidate: "Ứng tuyển" opens the job page, where the existing apply
 * flow (CV picker, cover letter) runs.
 */
export function AssistantJobCard({
  job,
  onNavigate,
}: {
  job: AssistantJobCardData;
  onNavigate?: () => void;
}) {
  const companyName = job.company?.name ?? "";
  const mode = WORK_MODE_LABEL[job.workMode as WorkMode] ?? job.workMode;
  const type = EMPLOYMENT_TYPE_LABEL[job.employmentType as EmploymentType] ?? job.employmentType;

  return (
    <article className="border-border bg-background rounded-lg border p-3 text-sm" aria-label={job.title}>
      <div className="flex items-start gap-2.5">
        <CompanyLogo
          name={companyName || job.title}
          logoUrl={job.company?.logoUrl ?? null}
          className="size-9"
        />
        <div className="min-w-0 flex-1">
          <Link
            href={PATH.JOB_DETAIL(job.id)}
            onClick={onNavigate}
            className="hover:text-primary line-clamp-2 font-medium transition-colors"
          >
            {job.title}
          </Link>
          {companyName && <p className="text-muted-foreground truncate text-xs">{companyName}</p>}
        </div>
      </div>
      <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1">
          <MapPin className="size-3" />
          {job.location}
        </span>
        <span className="inline-flex items-center gap-1">
          <Banknote className="size-3" />
          {formatSalaryRange(job.salaryMin, job.salaryMax, job.currency)}
        </span>
        <span>
          {mode} · {type}
        </span>
      </div>
      <div className="mt-2.5 flex justify-end">
        {job.isOpen ? (
          <Button asChild size="sm" className="h-7 rounded-full px-3 text-xs">
            <Link href={PATH.JOB_DETAIL(job.id)} onClick={onNavigate}>
              Ứng tuyển
            </Link>
          </Button>
        ) : (
          <span className="text-muted-foreground text-xs">Tin đã đóng</span>
        )}
      </div>
    </article>
  );
}
