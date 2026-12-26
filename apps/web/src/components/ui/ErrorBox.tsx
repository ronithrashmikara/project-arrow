export function ErrorBox({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="rounded-[10px] border border-warm-copper/60 bg-warm-copper/10 px-4 py-3 text-sm text-warm-copper"
    >
      <strong className="font-semibold">Could not load data. </strong>
      <span>{message}</span>
    </div>
  )
}