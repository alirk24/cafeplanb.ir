import './EnamadSeal.css'

/**
 * The café's eNamad trust seal (e-commerce trust mark), exactly as eNamad issues it: its own link and image, with
 * the referrer policy eNamad needs to check the seal is shown on the café's own site. On a phone it closes the
 * menu list; on a desktop it sits in the screen's bottom-left corner, over the poster.
 */
export default function EnamadSeal() {
  return (
    <div className="enamad-seal">
      <a
        referrerPolicy="origin"
        target="_blank"
        rel="noopener"
        href="https://trustseal.enamad.ir/?id=8853071&Code=dYFKTQUlX48v7uhyusTPb6s9CnJ3QDZt"
      >
        <img
          referrerPolicy="origin"
          src="https://trustseal.enamad.ir/logo.aspx?id=8853071&Code=dYFKTQUlX48v7uhyusTPb6s9CnJ3QDZt"
          alt="نماد اعتماد الکترونیکی"
          // eNamad's own attribute in the code it issues; kept as given.
          {...{ code: 'dYFKTQUlX48v7uhyusTPb6s9CnJ3QDZt' }}
        />
      </a>
    </div>
  )
}
