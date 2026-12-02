from decimal import Decimal

from src.domain.models import ComboDetail, MenuItem
from src.domain.text import plain_text


def test_plain_text_removes_editor_html():
    assert plain_text("<p>sopa con arrocillo y menudencias</p>") == "sopa con arrocillo y menudencias"
    html = "<p>Lomo &amp; papas</p><p>con arroz<br>y huevo</p>"
    assert plain_text(html) == "Lomo & papas con arroz y huevo"
    assert plain_text("Texto sin etiquetas") == "Texto sin etiquetas"
    assert plain_text(None) == ""
    assert plain_text("<p></p>") == ""


def test_menu_item_and_combo_reach_the_model_as_plain_text():
    item = MenuItem(
        productId="p1",
        name="Aguadito de pollo",
        description="<p>sopa con arrocillo y menudencias</p>",
        price=Decimal("10"),
    )
    assert item.description == "sopa con arrocillo y menudencias"
    combo = ComboDetail(
        id="c1", name="Combo", description="<p>Plato <strong>y</strong> bebida</p>", price=Decimal("20")
    )
    assert combo.description == "Plato y bebida"
    assert MenuItem(productId="p2", name="Sin descripción", price=Decimal("5")).description == ""
