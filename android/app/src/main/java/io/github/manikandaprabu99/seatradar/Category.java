package io.github.manikandaprabu99.seatradar;

import java.util.List;
import org.json.JSONArray;

/** One price tier of a show, as the theatre page lists it. */
final class Category {
    final String name;
    final double price;
    final boolean available;

    Category(String name, double price, boolean available) {
        this.name = name;
        this.price = price;
        this.available = available;
    }

    static JSONArray toJson(List<Category> categories) {
        JSONArray out = new JSONArray();
        for (Category c : categories) {
            out.put(Json.of("name", c.name, "price", c.price, "available", c.available));
        }
        return out;
    }
}
