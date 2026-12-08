const scheduleLinks = {
  Inglês: "turmas.html?oferta=ingles",
  Inglês_I: "turmas.html?oferta=ingles",
  Tutoria: "turmas.html?oferta=tutoria",
  Extra: "turmas.html?extras=1",
  Extras: "turmas.html?extras=1",
  "Opções de Aulas Extras": "turmas.html?extras=1",
  História: "turmas.html?oferta=historia",
  Geografia: "turmas.html?oferta=geografia",
  Ciências: "turmas.html?oferta=ciencias",
  "Ciências e Fé": "turmas.html?oferta=ciencias",
  "Química/Física": "turmas.html?oferta=quimica-fisica",
  Matemática: "turmas.html?oferta=matematica",
  Português: "turmas.html?oferta=portugues",
  "Português Bilíngue": "turmas.html?oferta=portugues",
  "Matemática Bilíngue": "turmas.html?oferta=matematica"
};

document.querySelectorAll(".schedule-table td").forEach((cell) => {
  const label = cell.querySelector("strong")?.textContent.replace(/\s+/g, " ").trim();
  const destination = scheduleLinks[label];
  if (!destination) return;

  let target = destination;

  const existingLink = cell.querySelector("a");
  if (existingLink) {
    existingLink.href = target;
    return;
  }

  const link = document.createElement("a");
  link.href = target;
  link.append(...cell.childNodes);
  cell.append(link);
});
