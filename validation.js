function check(ok, message = "Revisa los datos del formulario.", status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
function field(value, max, required = false) {
  const clean = value ?? "";
  check(
    typeof clean === "string" && clean.length <= max && !clean.includes("\0"),
  );
  check(!required || clean.trim());
  return clean.trim();
}
function contact(data) {
  const name = field(data.name, 90, true);
  const email = field(data.email, 254, true).toLowerCase();
  const phone = field(data.phone, 30);
  check(
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email),
    "Revisa el correo electrónico.",
  );
  check(
    !phone ||
      (/^[+()0-9 .-]+$/.test(phone) && phone.replace(/\D/g, "").length >= 6),
    "Revisa el teléfono.",
  );
  return [name, email, phone];
}

module.exports = { check, field, contact };
