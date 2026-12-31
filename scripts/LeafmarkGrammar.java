import java.io.*;
import java.util.*;
import static java.nio.charset.StandardCharsets.UTF_8;
import com.google.gson.Gson;
import org.languagetool.JLanguageTool;
import org.languagetool.Languages;
import org.languagetool.rules.RuleMatch;

// Pipe protocol. Each line contains a JSON string or a JSON array, in UTF-8.
// Java and CodeMirror both use UTF-16 offsets. Never send text to a network service.
public final class LeafmarkGrammar {
    record Finding(int from, int to, String message, List<String> options, String rule) {}

    public static void main(String[] args) throws Exception {
        PrintWriter replies = new PrintWriter(System.out, true, UTF_8);
        System.setOut(System.err);
        JLanguageTool checker = new JLanguageTool(Languages.getLanguageForShortCode("ru"));
        // The editor already has its own spelling dictionary and ignore list.
        for (var rule : checker.getAllRules())
            if (rule.isDictionaryBasedSpellingRule()) checker.disableRule(rule.getId());
        Gson gson = new Gson();
        BufferedReader reader = new BufferedReader(new InputStreamReader(System.in, UTF_8));
        for (String line; (line = reader.readLine()) != null;) {
            try {
                String text = gson.fromJson(line, String.class);
                List<Finding> findings = new ArrayList<>();
                for (RuleMatch m : checker.check(text)) {
                    String message = m.getMessage().replace("<suggestion>", "«").replace("</suggestion>", "»");
                    findings.add(new Finding(m.getFromPos(), m.getToPos(), message,
                        m.getSuggestedReplacements().stream().limit(5).toList(), m.getRule().getId()));
                }
                replies.println(gson.toJson(findings));
            } catch (Exception ex) {
                replies.println("null");
            }
        }
    }
}
