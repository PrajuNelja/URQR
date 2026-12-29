interface PackageUpgradeScreenProps {
  requiredModule: string;
  currentPackage: string;
}

export function PackageUpgradeScreen({
  requiredModule,
  currentPackage,
}: PackageUpgradeScreenProps) {
  return (
    <div
      data-testid="package-upgrade-screen"
      className="min-h-[70vh] w-full flex items-center justify-center p-6 bg-[var(--urqr-bg,#faf7f2)]"
    >
      <div className="max-w-md w-full rounded-2xl border border-amber-200 bg-white p-6 shadow-sm text-center flex flex-col gap-3">
        <div className="mx-auto inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900">
          NELJA TECH • PLAN UPGRADE REQUIRED
        </div>
        <h2 className="text-lg font-bold text-stone-900">
          {requiredModule} is not included in your current plan
        </h2>
        <p className="text-sm text-stone-600">
          Active package: <strong className="text-stone-900">{currentPackage}</strong>.
          Contact Nelja Tech to unlock {requiredModule} instantly without losing any data.
        </p>
        <div className="mt-1 rounded-xl bg-stone-50 border border-stone-200 p-3 text-xs text-stone-700">
          <div>Phone: <strong>8296453928 / 8618093520</strong></div>
          <div>Email: <strong>technelja@gmail.com</strong> • <strong>neljatech.in</strong></div>
        </div>
      </div>
    </div>
  );
}
