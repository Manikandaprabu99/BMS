package io.github.manikandaprabu99.seatradar;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** org.json without the checked exceptions. */
final class Json {
    private Json() {}

    static JSONObject of(Object... pairs) {
        return put(new JSONObject(), pairs);
    }

    static JSONObject put(JSONObject target, Object... pairs) {
        try {
            for (int i = 0; i < pairs.length; i += 2) {
                Object value = pairs[i + 1];
                target.put((String) pairs[i], value == null ? JSONObject.NULL : value);
            }
        } catch (JSONException e) {
            throw new IllegalArgumentException(e);
        }
        return target;
    }

    static JSONObject parse(String text) {
        if (text == null) return null;
        try {
            return new JSONObject(text);
        } catch (JSONException e) {
            return null;
        }
    }

    static JSONArray parseArray(String text) {
        if (text == null) return new JSONArray();
        try {
            return new JSONArray(text);
        } catch (JSONException e) {
            return new JSONArray();
        }
    }
}
