"""Rapports Excel communs (en-têtes LeaseCo, colonnes ajustées, volets figés)."""
from __future__ import annotations

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

BLEU = "015486"


def classeur(titre: str, synthese: list[tuple[str, object]], feuilles: list[tuple[str, list[str], list[dict]]], chemin: str) -> str:
    wb = Workbook()
    ws = wb.active
    ws.title = "Synthèse"
    ws["A1"] = titre
    ws["A1"].font = Font(bold=True, size=14, color=BLEU)
    for i, (k, v) in enumerate(synthese, start=3):
        ws.cell(i, 1, k).font = Font(color="5D6D80")
        ws.cell(i, 2, v).font = Font(bold=True)
    ws.column_dimensions["A"].width = 28
    ws.column_dimensions["B"].width = 48
    for nom, colonnes, lignes in feuilles:
        w = wb.create_sheet(nom[:31])
        w.append(colonnes)
        for c in w[1]:
            c.font = Font(bold=True, color="FFFFFF")
            c.fill = PatternFill("solid", fgColor=BLEU)
            c.alignment = Alignment(vertical="center")
        for l in lignes:
            w.append([l.get(c) for c in colonnes])
        for i, col in enumerate(colonnes, 1):
            largeur = max([len(str(col))] + [len(str(l.get(col) or "")) for l in lignes[:300]])
            w.column_dimensions[get_column_letter(i)].width = min(60, max(10, largeur + 2))
        w.freeze_panes = "A2"
        if lignes:
            w.auto_filter.ref = f"A1:{get_column_letter(len(colonnes))}{len(lignes) + 1}"
    wb.save(chemin)
    return chemin
