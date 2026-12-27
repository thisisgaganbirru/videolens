/** The contact address as a mail link, for running text. */
export default function ContactLink({ email }: { email: string }) {
  return (
    <a className="text-link contact-address" href={`mailto:${email}`}>
      {email}
    </a>
  );
}
